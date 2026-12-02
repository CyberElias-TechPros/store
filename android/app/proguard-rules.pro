# Keep kotlinx.serialization generated serializers (R8 keeps them by default via
# the @Serializable metadata rules shipped with the library; listed for clarity).
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt

# OkHttp / Coil: silence platform probing notes, keep none of their internals.
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# Line numbers for readable crash traces in Play Console.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
