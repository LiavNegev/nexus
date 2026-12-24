package io.github.liavnegev.nexus.platform

import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.oned.UPCEReader

/** Reads a product barcode from a grey picture, lying or standing. Not thread-safe: one per camera. */
class BarcodeDecoder {
    private val reader = MultiFormatReader().apply {
        setHints(
            mapOf(
                DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E),
                DecodeHintType.TRY_HARDER to true,
            ),
        )
    }
    private var last: String? = null

    /** The digits once two pictures in a row agree: a blurred picture can pass the check digit by chance. */
    fun confirmed(luma: ByteArray, width: Int, height: Int): String? {
        val code = decode(luma, width, height) ?: return null
        val same = code == last
        last = code
        return code.takeIf { same }
    }

    /** [luma] is one byte per pixel, row by row. The camera's picture lies on its side in portrait, so both ways are tried. */
    fun decode(luma: ByteArray, width: Int, height: Int): String? =
        read(luma, width, height) ?: read(quarterTurn(luma, width, height), height, width)

    private fun read(luma: ByteArray, width: Int, height: Int): String? = try {
        val source = PlanarYUVLuminanceSource(luma, width, height, 0, 0, width, height, false)
        val result = reader.decodeWithState(BinaryBitmap(GlobalHistogramBinarizer(source)))
        // A UPC-E code is short for a UPC-A one; its 8 digits would be mistaken for an EAN-8.
        if (result.barcodeFormat == BarcodeFormat.UPC_E) UPCEReader.convertUPCEtoUPCA(result.text) else result.text
    } catch (_: ReaderException) {
        null
    } finally {
        reader.reset()
    }

    private fun quarterTurn(luma: ByteArray, width: Int, height: Int): ByteArray {
        val out = ByteArray(width * height)
        for (y in 0 until height) for (x in 0 until width) out[x * height + (height - 1 - y)] = luma[y * width + x]
        return out
    }
}
