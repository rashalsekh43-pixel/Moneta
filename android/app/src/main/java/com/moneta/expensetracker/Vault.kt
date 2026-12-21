package com.moneta.expensetracker

import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.database.sqlite.SQLiteOpenHelper
import android.database.sqlite.SQLiteDatabase
import androidx.biometric.BiometricPrompt
import androidx.biometric.BiometricManager.Authenticators
import androidx.core.content.ContextCompat
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class LocalStore(context: Context): SQLiteOpenHelper(context,"ledger.db",null,1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE cache (name TEXT, part INTEGER, payload BLOB, PRIMARY KEY(name,part))")
    }
    override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) = Unit

    private fun key(): SecretKey {
        val alias = "moneta-local-v1"
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias,null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance("AES","AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    fun save(name:String, value:String) {
        writableDatabase.apply {
            beginTransaction()
            try {
                delete("cache","name=?",arrayOf(name))
                val secret=key()
                value.chunked(120000).forEachIndexed { index, part ->
                    val c=Cipher.getInstance("AES/GCM/NoPadding")
                    c.init(Cipher.ENCRYPT_MODE,secret)
                    c.updateAAD("$name/$index".toByteArray())
                    execSQL("INSERT INTO cache VALUES(?,?,?)", arrayOf(name,index,c.iv+c.doFinal(part.toByteArray())))
                }
                setTransactionSuccessful()
            } finally { endTransaction() }
        }
    }
    fun read(name:String):String = buildString {
        readableDatabase.rawQuery("SELECT part,payload FROM cache WHERE name=? ORDER BY part",arrayOf(name)).use {
            while(it.moveToNext()) {
                val bytes=it.getBlob(1)
                val c=Cipher.getInstance("AES/GCM/NoPadding")
                c.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,bytes,0,12))
                c.updateAAD("$name/${it.getInt(0)}".toByteArray())
                append(String(c.doFinal(bytes,12,bytes.size-12),Charsets.UTF_8))
            }
        }
    }
}

@CapacitorPlugin(name="Vault")
class Vault: Plugin() {
    private val db by lazy { LocalStore(context) }
    private fun slot(call:PluginCall) = when(call.getString("slot")) {
        "local" -> "local"
        "recovery" -> "recovery"
        else -> "session"
    }
    @PluginMethod fun quickAdd(call:PluginCall) {
        activity.runOnUiThread {
            val add = activity.intent.action == "com.moneta.expensetracker.ADD"
            if (add) activity.intent.action = Intent.ACTION_MAIN
            call.resolve(JSObject().apply { put("add", add) })
        }
    }
    @PluginMethod fun save(call:PluginCall) {
        try { db.save(slot(call),requireNotNull(call.getString("value"))); call.resolve() }
        catch (_:Exception) { call.reject("Unable to save offline changes.") }
    }
    @PluginMethod fun read(call:PluginCall) {
        try { call.resolve(JSObject().apply { put("value",db.read(slot(call))) }) }
        catch (_:Exception) { call.reject("Offline copy unavailable.") }
    }
    @PluginMethod fun clear(call:PluginCall) {
        context.getSharedPreferences("detection",0).edit().clear().commit()
        db.writableDatabase.delete("cache","name IN ('session','inbox')",null)
        call.resolve()
    }
    @PluginMethod fun unlock(call:PluginCall) {
        activity.runOnUiThread {
            val prompt=BiometricPrompt(activity,ContextCompat.getMainExecutor(context),object: BiometricPrompt.AuthenticationCallback(){
                override fun onAuthenticationSucceeded(result:BiometricPrompt.AuthenticationResult) = call.resolve()
                override fun onAuthenticationError(code:Int,msg:CharSequence) = call.reject(msg.toString())
            })
            prompt.authenticate(BiometricPrompt.PromptInfo.Builder().setTitle("Unlock Moneta")
                .setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK or Authenticators.DEVICE_CREDENTIAL).build())
        }
    }
    @PluginMethod fun configure(call:PluginCall) {
        val apps=call.getArray("apps") ?: JSArray()
        val allowed=(0 until apps.length()).map { apps.getString(it) }.intersect(PaymentListener.supported)
        context.getSharedPreferences("detection",0).edit().putStringSet("apps",allowed).commit()
        if(allowed.isEmpty()) db.save("inbox","")
        else activity.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        call.resolve()
    }
    @PluginMethod fun inbox(call:PluginCall) {
        try {
            val apps=context.getSharedPreferences("detection",0).getStringSet("apps",emptySet())
            call.resolve(JSObject().apply {
                put("apps",JSArray(apps))
                put("items",PaymentListener.review(context,call.getString("dismiss")))
            })
        } catch (_:Exception) { call.reject("Cannot read detections.") }
    }
}
