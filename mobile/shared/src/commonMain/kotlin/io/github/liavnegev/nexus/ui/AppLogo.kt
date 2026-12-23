package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import io.github.liavnegev.nexus.data.repo.AppIcon
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.allDrawableResources
import io.github.liavnegev.nexus.theme.nexusPalette
import org.jetbrains.compose.resources.imageResource

/**
 * Name of the bundled picture for a logo the server names by [slug], or null when this app version
 * has none. The files are copies of the web's logos, made by `pnpm brand:app-logos`: nothing is
 * downloaded, so logos show offline and after a cold start.
 */
internal fun appLogoResource(slug: String?): String? =
    slug?.let { "app_logo_" + it.replace('-', '_') }?.takeIf { it in Res.allDrawableResources }

/** App logo at a fixed [size], drawn as on the web (no tile); [name]'s first letter when there is no logo. */
@Composable
internal fun AppLogo(slug: String?, name: String, size: Dp) {
    val resource = appLogoResource(slug)?.let { Res.allDrawableResources[it] }
    if (resource != null) {
        Image(imageResource(resource), null, Modifier.size(size), contentScale = ContentScale.Fit, filterQuality = FilterQuality.High)
    } else {
        LogoBox(size, Modifier.background(nexusPalette().surface2, CircleShape)) {
            Text(name.take(1).uppercase(), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        }
    }
}

/** A container's (or stack's) logo: the app's, or the emoji the server chose, as on the web. */
@Composable
internal fun ContainerLogo(icon: AppIcon?, name: String, size: Dp) {
    val emoji = icon?.value?.takeIf { icon.kind == "emoji" } ?: return AppLogo(icon?.slug, name, size)
    LogoBox(size) {
        // Sized in dp, not sp: a picture, so it must not outgrow its box with a large system font.
        val font = with(LocalDensity.current) { (size * 0.7f).toSp() }
        Text(emoji, fontSize = font, lineHeight = font, maxLines = 1, softWrap = false)
    }
}

/** Decorative: the name next to it is the label. */
@Composable
private fun LogoBox(size: Dp, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Box(Modifier.size(size).then(modifier).clearAndSetSemantics {}, contentAlignment = Alignment.Center) { content() }
}
