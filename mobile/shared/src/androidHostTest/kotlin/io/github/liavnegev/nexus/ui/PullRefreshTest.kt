package io.github.liavnegev.nexus.ui

import android.content.ComponentName
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals

/**
 * What the user feels and sees when pulling a page down, with a real finger movement on a real
 * page: the tap at the threshold and the logo loader both went missing once without a test failing.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "en")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PullRefreshTest {
    /** The library has no activity of its own; Android starts only the ones it knows. */
    @get:Rule(order = 0) val knownActivity = object : ExternalResource() {
        override fun before() {
            val app = RuntimeEnvironment.getApplication()
            shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app, ComponentActivity::class.java))
        }
    }
    @get:Rule(order = 1) val rule = createAndroidComposeRule<ComponentActivity>()

    private var refreshing by mutableStateOf(false)
    private var refreshes = 0
    private lateinit var view: View

    @Before fun page() {
        // The loader never stops moving, so the test moves the clock itself instead of waiting for it.
        rule.mainClock.autoAdvance = false
        rule.setContent {
            view = LocalView.current
            PullRefreshBox({ refreshing }, { refreshes++; refreshing = true }, Modifier.fillMaxSize().testTag("page")) {
                LazyColumn(Modifier.fillMaxSize()) { items(50) { Text("Row $it") } }
            }
        }
        frames()
    }

    private fun frames(ms: Long = 1_000) = rule.mainClock.advanceTimeBy(ms)
    private fun lastHaptic() = shadowOf(view).lastHapticFeedbackPerformed()
    private fun finger(block: androidx.compose.ui.test.TouchInjectionScope.() -> Unit) { rule.onNodeWithTag("page").performTouchInput(block); frames(50) }

    @Test fun theThresholdIsFeltOnceAndBeforeLettingGo() {
        finger { down(Offset(100f, 20f)); repeat(5) { moveBy(Offset(0f, 20.dp.toPx())) } }
        assertEquals(-1, lastHaptic()) // about 50 dp so far, half of the finger's way
        finger { repeat(5) { moveBy(Offset(0f, 20.dp.toPx())) } }
        assertEquals(HapticFeedbackConstants.VIRTUAL_KEY, lastHaptic())
        assertEquals(0, refreshes)
        finger { up() }
        assertEquals(1, refreshes)
    }

    @Test fun theLogoLoaderShowsOverThePageUntilTheRefreshEnds() {
        rule.onNodeWithTag(REFRESH_COVER_TAG).assertDoesNotExist()
        finger { down(Offset(100f, 20f)); repeat(12) { moveBy(Offset(0f, 20.dp.toPx())) }; up() }
        frames()
        rule.onNodeWithTag(REFRESH_COVER_TAG).assertIsDisplayed()
        rule.onNodeWithContentDescription("Refreshing", substring = true).assertExists() // the spinner is still there too
        rule.onNodeWithText("Row 0").assertExists() // and the last data under it
        refreshing = false
        frames()
        rule.onNodeWithTag(REFRESH_COVER_TAG).assertDoesNotExist()
        rule.onNodeWithContentDescription("Refreshing", substring = true).assertDoesNotExist()
    }

    @Test fun aShortPullDoesNeither() {
        finger { down(Offset(100f, 20f)); repeat(4) { moveBy(Offset(0f, 20.dp.toPx())) }; up() }
        frames()
        assertEquals(0, refreshes)
        assertEquals(-1, lastHaptic())
        rule.onNodeWithTag(REFRESH_COVER_TAG).assertDoesNotExist()
    }
}
