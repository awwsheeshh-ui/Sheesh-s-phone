package com.awwsheeshh.toolbox

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ToolboxPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
