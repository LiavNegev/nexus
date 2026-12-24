package io.github.liavnegev.nexus.platform

import com.google.zxing.BarcodeFormat
import com.google.zxing.MultiFormatWriter
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Draws real barcodes into a grey picture, as the camera delivers them. */
class BarcodeDecoderTest {
    private val w = 640
    private val h = 480

    private fun picture(code: String, format: BarcodeFormat, standing: Boolean = false): ByteArray {
        val bars = MultiFormatWriter().encode(code, format, 400, 200)
        val out = ByteArray(w * h) { 230.toByte() }
        for (y in 0 until bars.height) for (x in 0 until bars.width) if (bars[x, y]) {
            if (standing) out[(x + 40) * w + y + 200] = 20 else out[(y + 100) * w + x + 100] = 20
        }
        return out
    }

    @Test fun readsTheFourProductFormats() {
        val d = BarcodeDecoder()
        assertEquals("7290004131074", d.decode(picture("7290004131074", BarcodeFormat.EAN_13), w, h))
        assertEquals("96385074", d.decode(picture("96385074", BarcodeFormat.EAN_8), w, h))
        // UPC-A may be read as the EAN-13 it is; the app and the server treat both the same.
        assertEquals("036000291452", d.decode(picture("036000291452", BarcodeFormat.UPC_A), w, h)?.takeLast(12))
        // UPC-E is written out in full, or its 8 digits would pass for an EAN-8.
        assertEquals("012345000065", d.decode(picture("01234565", BarcodeFormat.UPC_E), w, h))
    }

    @Test fun readsACodeStandingOnItsSide() {
        assertEquals("7290004131074", BarcodeDecoder().decode(picture("7290004131074", BarcodeFormat.EAN_13, standing = true), w, h))
    }

    @Test fun reportsOnlyWhatTwoPicturesAgreeOn() {
        val d = BarcodeDecoder()
        assertNull(d.confirmed(ByteArray(w * h) { 200.toByte() }, w, h))
        assertNull(d.confirmed(picture("7290004131074", BarcodeFormat.EAN_13), w, h))
        assertNull(d.confirmed(picture("96385074", BarcodeFormat.EAN_8), w, h))
        assertEquals("96385074", d.confirmed(picture("96385074", BarcodeFormat.EAN_8), w, h))
    }
}
