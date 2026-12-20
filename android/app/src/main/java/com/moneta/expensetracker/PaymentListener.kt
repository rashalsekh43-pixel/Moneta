package com.moneta.expensetracker

import android.app.Notification
import android.content.Context
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import org.json.JSONArray
import java.security.MessageDigest

class PaymentListener: NotificationListenerService() {
    companion object {
        val supported=setOf("com.phonepe.app","com.google.android.apps.nbu.paisa.user","net.one97.paytm","in.org.npci.upiapp","com.sbi.lotusintouch","com.snapwork.hdfc","com.csam.icici.bank.imobile")
        @Synchronized fun review(context:Context,dismiss:String?=null,entry:JSONObject?=null):JSONArray {
            return LocalStore(context).use { db ->
                val items=JSONArray(db.read("inbox").ifEmpty { "[]" })
                val visible=JSONArray()
                var seen=false
                for(i in 0 until items.length()){
                    val item=items.getJSONObject(i)
                    if(item.getString("id")==dismiss) item.put("dismissed",true)
                    if(item.getString("id")==entry?.getString("id")) seen=true
                    if(!item.optBoolean("dismissed")) visible.put(item)
                }
                if(entry!=null && !seen) items.put(entry)
                while(items.length()>100) items.remove(0)
                if(entry!=null || dismiss!=null) db.save("inbox",items.toString())
                visible
            }
        }
    }
    override fun onNotificationPosted(s:StatusBarNotification) {
        val pkg=s.packageName
        if(pkg !in supported || getSharedPreferences("detection",0).getStringSet("apps",emptySet())?.contains(pkg)!=true) return
        val extras=s.notification.extras
        val text=listOf(Notification.EXTRA_TITLE,Notification.EXTRA_BIG_TEXT,Notification.EXTRA_TEXT)
            .mapNotNull { extras.getCharSequence(it)?.toString() }.joinToString(" ").take(1000)
        if(Regex("otp|pin|passcode|password|verification|authenticat|one.time|failed|declined|revers|refund|pending|request|unsuccess|cancel|processing|login|sign.in|code",RegexOption.IGNORE_CASE).containsMatchIn(text)) return
        val amount=Regex("""(?i)(?:₹|INR|Rs\.?)\s*([0-9,]+(?:\.\d{1,2})?)""").find(text)?.groupValues?.get(1)?.replace(",","")?.toDoubleOrNull() ?: return
        val verb=Regex("""(?i)\b(debited|credited|paid|received|sent)\b""").find(text)?.value?.lowercase() ?: return
        val title=Regex("""(?i)\b(?:to|from)\s+([\p{L} ]{2,40}?)(?=\s+(?:on|via|using|at|ref|upi)\b|[.,@]|$)""").find(text)?.groupValues?.get(1)?.trim() ?: "Payment"
        val ref=Regex("""(?i)(?:a/c|account)\s*[*x-]+(\d{4})\b""").find(text)?.groupValues?.get(1) ?: ""
        val txn=Regex("""(?i)(?:utr|ref|txn)[ :#-]*(\d{10,22})""").find(text)?.groupValues?.get(1)
        val fingerprint=txn ?: "$amount/$verb/$title/${s.postTime/120000}"
        val id=MessageDigest.getInstance("SHA-256").digest(fingerprint.toByteArray()).joinToString(""){"%02x".format(it)}
        val item=JSONObject().put("id",id).put("amount",amount).put("title",title).put("ref",ref).put("time",s.postTime)
            .put("type",if(verb=="received" || verb=="credited") "income" else "expense").put("app",pkg)
        runCatching { review(this,null,item) }
    }
}
