package io.github.liavnegev.nexus.ui.modules.smarthome

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.text.font.FontWeight
import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.api.models.Entity
import io.github.liavnegev.nexus.api.models.EntityAction.Action
import io.github.liavnegev.nexus.data.repo.can
import io.github.liavnegev.nexus.data.repo.fmt1
import io.github.liavnegev.nexus.data.repo.num
import io.github.liavnegev.nexus.data.repo.strings
import io.github.liavnegev.nexus.data.repo.text
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/** run(action, numeric value, text value) */
internal typealias RunEntity = (Action, Double?, String?) -> Unit

internal fun stateRes(state: String): StringResource? = when (state) {
    "on" -> Res.string.smarthome_state_on
    "off" -> Res.string.smarthome_state_off
    "open" -> Res.string.smarthome_state_open
    "closed" -> Res.string.smarthome_state_closed
    "opening" -> Res.string.smarthome_state_opening
    "closing" -> Res.string.smarthome_state_closing
    "locked" -> Res.string.smarthome_state_locked
    "unlocked" -> Res.string.smarthome_state_unlocked
    "unavailable" -> Res.string.smarthome_state_unavailable
    "unknown" -> Res.string.smarthome_state_unknown
    "playing" -> Res.string.smarthome_state_playing
    "paused" -> Res.string.smarthome_state_paused
    "idle" -> Res.string.smarthome_state_idle
    "docked" -> Res.string.smarthome_state_docked
    "cleaning" -> Res.string.smarthome_state_cleaning
    "returning" -> Res.string.smarthome_state_returning
    "heat" -> Res.string.smarthome_state_heat
    "cool" -> Res.string.smarthome_state_cool
    "heat_cool" -> Res.string.smarthome_state_heat_cool
    "auto" -> Res.string.smarthome_state_auto
    "dry" -> Res.string.smarthome_state_dry
    "fan_only" -> Res.string.smarthome_state_fan_only
    else -> null
}

@Composable
private fun stateText(state: String): String = stateRes(state)?.let { stringResource(it) } ?: state

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun EntityTile(entity: Entity, canControl: Boolean, run: RunEntity) {
    val palette = nexusPalette()
    val on = entity.state == "on"
    val domain = entity.domain
    val showsValue = domain == "sensor" || domain == "binary_sensor" || domain !in setOf("scene", "script", "button")
    val unit = entity.text("unit_of_measurement").orEmpty()
    val valueText = if (domain == "sensor" && stateRes(entity.state) == null) (if (unit.isNotEmpty()) isolateLtr("${entity.state} $unit") else entity.state) else stateText(entity.state)

    NxCard(modifier = Modifier.alpha(if (entity.state == "unavailable") 0.6f else 1f)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
            Text(entity.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            if (showsValue) Text(
                valueText,
                style = MaterialTheme.typography.bodyMedium.merge(if (domain == "sensor") NexusNumbers else androidx.compose.ui.text.TextStyle.Default),
                fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                color = if (on) palette.accentInk else MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (!canControl) return@NxCard

        @Composable fun act(action: Action, label: StringResource, primary: Boolean = false) {
            if (!entity.can(action.value)) return
            NxButton(stringResource(label), { run(action, null, null) }, variant = if (primary) NxButtonVariant.Primary else NxButtonVariant.Outline)
        }

        when (domain) {
            "light", "switch", "fan", "media_player" -> {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    val toggle = if (on) Action.TURN_OFF else Action.TURN_ON
                    if (entity.can(toggle.value)) {
                        // Orange only while the thing is on, like the web tile.
                        NxButton(
                            stringResource(if (on) Res.string.smarthome_tile_on else Res.string.smarthome_tile_off), { run(toggle, null, null) },
                            variant = if (on) NxButtonVariant.Primary else NxButtonVariant.Outline,
                        )
                    }
                    if (domain == "media_player") act(Action.MEDIA_PLAY_PAUSE, Res.string.smarthome_tile_play_pause)
                }
                if (domain == "light" && on && entity.can(Action.SET_BRIGHTNESS.value)) {
                    LabeledSlider(stringResource(Res.string.smarthome_tile_brightness), 1f..255f, (entity.num("brightness") ?: 255.0).toFloat(), { "${kotlin.math.round(it / 255f * 100).toInt()}%" }) {
                        run(Action.SET_BRIGHTNESS, it.toDouble(), null)
                    }
                }
            }
            "cover" -> {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    act(Action.OPEN_COVER, Res.string.smarthome_tile_open)
                    act(Action.STOP_COVER, Res.string.smarthome_tile_stop)
                    act(Action.CLOSE_COVER, Res.string.smarthome_tile_close)
                }
                if (entity.can(Action.SET_COVER_POSITION.value)) {
                    LabeledSlider(stringResource(Res.string.smarthome_tile_position), 0f..100f, (entity.num("current_position") ?: 0.0).toFloat(), { "${it.toInt()}%" }) {
                        run(Action.SET_COVER_POSITION, kotlin.math.round(it).toDouble(), null)
                    }
                }
            }
            "climate" -> {
                val target = entity.num("temperature")
                entity.num("current_temperature")?.let {
                    Text(stringResource(Res.string.smarthome_tile_current, fmt1(it) + "°"), style = MaterialTheme.typography.bodyMedium.merge(NexusNumbers), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (entity.can(Action.SET_TEMPERATURE.value) && target != null) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                        NxIconButton(Lucide.Minus, "−", { run(Action.SET_TEMPERATURE, target - 0.5, null) })
                        Text(fmt1(target) + "°", style = MaterialTheme.typography.titleLarge.merge(NexusNumbers))
                        NxIconButton(Lucide.Plus, "+", { run(Action.SET_TEMPERATURE, target + 0.5, null) })
                    }
                }
                val modes = entity.strings("hvac_modes")
                if (entity.can(Action.SET_HVAC_MODE.value) && modes.isNotEmpty()) {
                    var open by remember { mutableStateOf(false) }
                    Text(stringResource(Res.string.smarthome_tile_mode), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    NxButton(stateText(entity.state), { open = true }, variant = NxButtonVariant.Outline, icon = Lucide.ChevronDown)
                    DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                        modes.forEach { m -> DropdownMenuItem(text = { Text(stateText(m)) }, onClick = { open = false; run(Action.SET_HVAC_MODE, null, m) }) }
                    }
                }
            }
            "scene", "script" -> act(Action.ACTIVATE, Res.string.smarthome_tile_activate, primary = true)
            "button" -> act(Action.PRESS, Res.string.smarthome_tile_press, primary = true)
            "vacuum" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                act(Action.START, Res.string.smarthome_tile_start)
                act(Action.RETURN_TO_BASE, Res.string.smarthome_tile_return_to_base)
            }
            "lock" -> FlowRow(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                act(Action.LOCK, Res.string.smarthome_tile_lock)
                act(Action.UNLOCK, Res.string.smarthome_tile_unlock)
            }
        }
    }
}

/** A slider that sends its value once, when the finger lifts. */
@Composable
private fun LabeledSlider(label: String, range: ClosedFloatingPointRange<Float>, value: Float, format: (Float) -> String, onCommit: (Float) -> Unit) {
    var local by remember(value) { mutableStateOf<Float?>(null) }
    val shown = local ?: value
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(format(shown), style = MaterialTheme.typography.labelMedium.merge(NexusNumbers))
    }
    Slider(value = shown.coerceIn(range), onValueChange = { local = it }, valueRange = range, onValueChangeFinished = { local?.let(onCommit) })
}
