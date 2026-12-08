-keep class com.google.ai.edge.litertlm.** { *; }
-keep @interface com.google.ai.edge.litertlm.Tool
-keep @interface com.google.ai.edge.litertlm.ToolParam
-keepclassmembers class com.awwsheeshh.rumi2.ai.** {
    @com.google.ai.edge.litertlm.Tool <methods>;
}
-keep class com.awwsheeshh.rumi2.ai.Rumi2Bridge { *; }
-keep class com.awwsheeshh.rumi2.ai.Rumi2Bridge$* { *; }
