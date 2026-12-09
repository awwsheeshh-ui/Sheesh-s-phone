# LiteRT-LM resolves @Tool/@ToolParam annotations and tool signatures through
# kotlin-reflect at runtime; shrinking or obfuscating them breaks tool calling.
-keep class com.google.ai.edge.litertlm.** { *; }
-keep @interface com.google.ai.edge.litertlm.Tool
-keep @interface com.google.ai.edge.litertlm.ToolParam
-keepclassmembers class com.awwsheeshh.rumi.ai.** {
    @com.google.ai.edge.litertlm.Tool <methods>;
}
-keep class com.awwsheeshh.rumi.ai.RumiAiBridge { *; }
-keep class com.awwsheeshh.rumi.ai.RumiAiBridge$* { *; }
