package com.awwsheeshh.neetmare

import com.awwsheeshh.neetmare.nightmare.NightmarePlugin
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        registerPlugin(NightmarePlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
