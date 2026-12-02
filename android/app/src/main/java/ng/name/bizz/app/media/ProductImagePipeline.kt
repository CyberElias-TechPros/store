package ng.name.bizz.app.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import androidx.exifinterface.media.ExifInterface
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.IOException

data class EncodedImage(val bytes: ByteArray, val width: Int, val height: Int)

/** One logical product photo, as the three files `POST /api/v1/media/product-images` expects. */
data class ImageVariants(val thumb: EncodedImage, val medium: EncodedImage, val large: EncodedImage)

/**
 * The same pipeline the web form runs (`src/ui/image-pipeline.ts`): one photo
 * becomes three WebP variants — 320w, 800w, 1400w — where medium stays under
 * 80 KB and large under 400 KB by walking a quality ladder (82 → 45). The
 * server stores the three files under one base key and the storefront serves
 * `-thumb/-medium/-large.webp` from it.
 */
object ProductImagePipeline {
    const val THUMB_WIDTH = 320
    const val MEDIUM_WIDTH = 800
    const val LARGE_WIDTH = 1400
    const val MEDIUM_MAX_BYTES = 80_000
    const val LARGE_MAX_BYTES = 400_000
    const val LOGO_WIDTH = 512
    const val LOGO_MAX_BYTES = 400_000

    private val QUALITY_LADDER = intArrayOf(82, 70, 58, 45)

    suspend fun fromUri(context: Context, uri: Uri): ImageVariants = withContext(Dispatchers.IO) {
        val upright = decodeUpright(context, uri, LARGE_WIDTH) ?: throw IOException("Could not read that image.")
        try {
            ImageVariants(
                thumb = encodeScaled(upright, THUMB_WIDTH, maxBytes = 0),
                medium = encodeScaled(upright, MEDIUM_WIDTH, maxBytes = MEDIUM_MAX_BYTES),
                large = encodeScaled(upright, LARGE_WIDTH, maxBytes = LARGE_MAX_BYTES),
            )
        } finally {
            upright.recycle()
        }
    }

    /** A square-ish JPEG for `POST /api/v1/media/uploads?scope=logos` (≤ 2 MB on the server). */
    suspend fun logoFromUri(context: Context, uri: Uri): ByteArray = withContext(Dispatchers.IO) {
        val bitmap = decodeUpright(context, uri, LOGO_WIDTH) ?: throw IOException("Could not read that image.")
        try {
            val scaled = scaleToFit(bitmap, LOGO_WIDTH)
            var out = ByteArrayOutputStream()
            for (quality in QUALITY_LADDER) {
                out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
                if (out.size() <= LOGO_MAX_BYTES) break
            }
            if (scaled !== bitmap) scaled.recycle()
            out.toByteArray()
        } finally {
            bitmap.recycle()
        }
    }

    private fun sampleSize(width: Int, height: Int, target: Int): Int {
        var sample = 1
        while (maxOf(width, height) / (sample * 2) >= target) sample *= 2
        return sample
    }

    /** Decode at roughly the large size, then apply EXIF orientation so uploads are never sideways. */
    private fun decodeUpright(context: Context, uri: Uri, target: Int): Bitmap? {
        val resolver = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) } ?: return null
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        val options = BitmapFactory.Options().apply {
            inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight, target)
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) } ?: return null

        val orientation = resolver.openInputStream(uri)?.use { stream ->
            runCatching { ExifInterface(stream).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
                .getOrDefault(ExifInterface.ORIENTATION_NORMAL)
        } ?: ExifInterface.ORIENTATION_NORMAL

        val matrix = Matrix().apply {
            when (orientation) {
                ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)
                ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
                ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(270f)
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)
                ExifInterface.ORIENTATION_TRANSPOSE -> { postRotate(90f); postScale(-1f, 1f) }
                ExifInterface.ORIENTATION_TRANSVERSE -> { postRotate(270f); postScale(-1f, 1f) }
            }
        }
        if (matrix.isIdentity) return decoded
        val upright = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
        if (upright !== decoded) decoded.recycle()
        return upright
    }

    private fun scaleToFit(source: Bitmap, targetWidth: Int): Bitmap {
        val width = minOf(source.width, targetWidth)
        val height = maxOf(1, Math.round(source.height * (width.toDouble() / source.width)).toInt())
        if (width == source.width && height == source.height) return source
        return Bitmap.createScaledBitmap(source, width, height, true)
    }

    /** Scale (never up) to `targetWidth`, then encode WebP walking the quality ladder until within budget. */
    private fun encodeScaled(source: Bitmap, targetWidth: Int, maxBytes: Int): EncodedImage {
        val scaled = scaleToFit(source, targetWidth)
        val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            @Suppress("DEPRECATION")
            Bitmap.CompressFormat.WEBP
        }
        var bytes: ByteArray = ByteArray(0)
        for (quality in QUALITY_LADDER) {
            val out = ByteArrayOutputStream()
            scaled.compress(format, quality, out)
            bytes = out.toByteArray()
            if (maxBytes <= 0 || bytes.size <= maxBytes) break
        }
        val width = scaled.width
        val height = scaled.height
        if (scaled !== source) scaled.recycle()
        return EncodedImage(bytes, width, height)
    }
}
