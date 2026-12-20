package com.moneta.expensetracker;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(Vault.class);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        super.onCreate(state);
    }
}
