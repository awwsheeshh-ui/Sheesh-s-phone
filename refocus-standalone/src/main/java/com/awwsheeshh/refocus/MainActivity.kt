package com.awwsheeshh.refocus

import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        registerPlugin(RefocusPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
