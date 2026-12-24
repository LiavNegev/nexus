package io.github.liavnegev.nexus

import io.github.liavnegev.nexus.data.repo.ContainerView
import io.github.liavnegev.nexus.data.repo.MeterTone
import io.github.liavnegev.nexus.data.repo.SortMode
import io.github.liavnegev.nexus.data.repo.StatusTone
import io.github.liavnegev.nexus.data.repo.UsageRow
import io.github.liavnegev.nexus.data.repo.bucketMs
import io.github.liavnegev.nexus.data.repo.chartRuns
import io.github.liavnegev.nexus.data.repo.clockWithSeconds
import io.github.liavnegev.nexus.data.repo.filterLogLines
import io.github.liavnegev.nexus.data.repo.fixed
import io.github.liavnegev.nexus.data.repo.formatBytes
import io.github.liavnegev.nexus.data.repo.formatPercent
import io.github.liavnegev.nexus.data.repo.groupByProject
import io.github.liavnegev.nexus.data.repo.meterLit
import io.github.liavnegev.nexus.data.repo.meterTone
import io.github.liavnegev.nexus.data.repo.nearestVisible
import io.github.liavnegev.nexus.data.repo.niceMax
import io.github.liavnegev.nexus.data.repo.parseLogLines
import io.github.liavnegev.nexus.data.repo.scaleX
import io.github.liavnegev.nexus.data.repo.scaleY
import io.github.liavnegev.nexus.data.repo.segments
import io.github.liavnegev.nexus.data.repo.sortContainers
import io.github.liavnegev.nexus.data.repo.statusTone
import io.github.liavnegev.nexus.data.repo.usageRows
import io.github.liavnegev.nexus.data.repo.visibleSlice
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private fun c(name: String, state: String = "running", project: String? = null, cpu: Double? = null, mem: Double? = null, health: String? = null, exit: Int = 0, oom: Boolean = false) =
    ContainerView(id = name, name = name, state = state, project = project, cpuPct = cpu, memUsed = mem, health = health, exitCode = exit, oomKilled = oom)

class ServerLogicTest {
    @Test fun formatsBytesLikeTheWeb() {
        assertEquals("0 B", formatBytes(0.0))
        assertEquals("512 B", formatBytes(512.0))
        assertEquals("1.5 KB", formatBytes(1536.0))
        assertEquals("150 MB", formatBytes(150.0 * 1024 * 1024))
        assertEquals("2.0 GB", formatBytes(2.0 * 1024 * 1024 * 1024))
        assertEquals("–", formatBytes(null))
    }

    @Test fun formatsPercent() {
        assertEquals("42%", formatPercent(42.4))
        assertEquals("3.2%", formatPercent(3.24, 1))
        assertEquals("–", formatPercent(null))
        assertEquals("0.50", fixed(0.5, 2))
        assertEquals("-1.5", fixed(-1.5, 1))
    }

    @Test fun meterLightsAtLeastOneBlock() {
        assertEquals(0, meterLit(0.0))
        assertEquals(1, meterLit(1.0))
        assertEquals(10, meterLit(50.0))
        assertEquals(20, meterLit(150.0))
        // Temperature scale 30..90.
        assertEquals(0, meterLit(30.0, 30.0, 90.0))
        assertEquals(10, meterLit(60.0, 30.0, 90.0))
    }

    @Test fun meterTones() {
        assertEquals(MeterTone.Normal, meterTone(79.0))
        assertEquals(MeterTone.Warning, meterTone(80.0))
        assertEquals(MeterTone.Danger, meterTone(90.0))
        assertEquals(MeterTone.Warning, meterTone(76.0, 75.0, 85.0))
    }

    @Test fun statusToneCombinesStateHealthAndExitCode() {
        assertEquals(StatusTone.Good, statusTone(c("a")))
        assertEquals(StatusTone.Bad, statusTone(c("a", health = "unhealthy")))
        assertEquals(StatusTone.Warning, statusTone(c("a", health = "starting")))
        assertEquals(StatusTone.Warning, statusTone(c("a", state = "restarting")))
        assertEquals(StatusTone.Idle, statusTone(c("a", state = "exited", exit = 0)))
        assertEquals(StatusTone.Idle, statusTone(c("a", state = "exited", exit = 137)))
        assertEquals(StatusTone.Bad, statusTone(c("a", state = "exited", exit = 1)))
        assertEquals(StatusTone.Bad, statusTone(c("a", state = "exited", oom = true)))
    }

    @Test fun sortsHeaviestFirstWithStoppedLast() {
        val list = listOf(c("b", cpu = 5.0), c("a", state = "exited"), c("c", cpu = 50.0), c("d", cpu = 5.0))
        assertEquals(listOf("c", "b", "d", "a"), sortContainers(list, SortMode.Cpu).map { it.name })
        assertEquals(listOf("a", "b", "c", "d"), sortContainers(list, SortMode.Name).map { it.name })
        assertEquals(list, sortContainers(list, SortMode.Stack))
    }

    @Test fun groupsByStackWithLooseLast() {
        val groups = groupByProject(listOf(c("x"), c("b1", project = "beta"), c("a1", project = "alpha"), c("b2", project = "beta")))
        assertEquals(listOf("alpha", "beta", null), groups.map { it.first })
        assertEquals(2, groups[1].second.size)
    }

    @Test fun niceMaxPicksReadableTops() {
        assertEquals(100.0, niceMax(10.0, 100.0))
        assertEquals(1.0, niceMax(0.0))
        assertEquals(2.0, niceMax(1.3))
        assertEquals(5.0, niceMax(3.0))
        assertEquals(50.0, niceMax(42.0))
        assertEquals(250.0, niceMax(240.0))
    }

    @Test fun scalesPointsIntoThePlot() {
        assertEquals(100f, scaleY(0.0, 50.0, 100f))
        assertEquals(0f, scaleY(50.0, 50.0, 100f))
        assertEquals(0f, scaleY(500.0, 50.0, 100f)) // clamped
        assertEquals(50f, scaleY(25.0, 50.0, 100f))
        assertEquals(0f, scaleX(1000, 1000, 3000, 200f))
        assertEquals(100f, scaleX(2000, 1000, 3000, 200f))
        assertEquals(100f, scaleX(5, 5, 5, 200f)) // a single instant sits in the middle
    }

    @Test fun picksTheNearestVisiblePointWithAValue() {
        val t = listOf(0L, 100L, 200L, 300L)
        val v = listOf(1.0, 2.0, null, 4.0)
        assertEquals(1, nearestVisible(t, v, 0, 300, 0.3f))
        assertEquals(1, nearestVisible(t, v, 0, 300, 0.6f)) // 200 has no value
        assertEquals(1, nearestVisible(t, v, 50, 250, 1f)) // 300 is closer but not visible
        assertNull(nearestVisible(t, v, 120, 180, 0.5f))
        assertNull(nearestVisible(emptyList(), emptyList(), 0, 0, 0.5f))
    }

    @Test fun drawsOneNeighbourOnEachSideOfTheVisiblePart() {
        val t = listOf(0L, 100L, 200L, 300L, 400L)
        assertEquals(1..3, visibleSlice(t, 150, 250))
        assertEquals(0..4, visibleSlice(t, 0, 400))
        assertEquals(1..2, visibleSlice(t, 120, 180)) // between two points: the line crosses
        assertNull(visibleSlice(t, 500, 600))
        assertNull(visibleSlice(emptyList(), 0, 10))
    }

    @Test fun longSilenceBreaksTheLiveLine() {
        val t = listOf(0L, 2_000L, 30_000L, 32_000L)
        assertEquals(listOf(0..1, 2..3), chartRuns(t, listOf(1.0, 1.0, 1.0, 1.0), 10_000))
        assertEquals(listOf(0..3), chartRuns(t, listOf(1.0, 1.0, 1.0, 1.0), Long.MAX_VALUE))
        assertEquals(listOf(0..0, 2..3), chartRuns(t, listOf(1.0, null, 1.0, 1.0), Long.MAX_VALUE))
    }

    @Test fun clockShowsSeconds() {
        assertEquals("14:30:07", clockWithSeconds("14:30", 1_700_000_047_000))
        assertEquals("2:30:07 PM", clockWithSeconds("2:30 PM", 1_700_000_047_000))
    }

    @Test fun gapsBreakTheLine() {
        assertEquals(listOf(0..1, 3..4), segments(listOf(1, 2, null, 4, 5)))
        assertEquals(emptyList(), segments(listOf<Int?>(null, null)))
        assertEquals(listOf(0..0), segments(listOf(1, null)))
    }

    @Test fun bucketsMatchTheServer() {
        assertEquals(30_000L, bucketMs("1h"))
        assertEquals(300_000L, bucketMs("24h"))
        assertEquals(1_800_000L, bucketMs("7d"))
    }

    @Test fun parsesLogLines() {
        val raw = "2026-12-19T10:11:12.345Z hello world\n\u001B[31mred\u001B[0m plain\r\n\n"
        val lines = parseLogLines(raw)
        assertEquals(2, lines.size)
        assertEquals("10:11:12", lines[0].time)
        assertEquals("hello world", lines[0].text)
        assertNull(lines[1].time)
        assertEquals("red plain", lines[1].text)
        assertEquals(1, filterLogLines(lines, " HELLO ").size)
        assertEquals(2, filterLogLines(lines, "").size)
    }

    @Test fun breakdownRowsCapAtEightAndAddOutside() {
        val items = (1..10).map { "c$it" to it.toDouble() } + ("zero" to 0.0) + ("none" to null)
        val rows = usageRows(items, outside = 3.0)
        assertEquals(10, rows.size) // 8 + rest + outside
        assertEquals("c10", rows[0].label)
        assertEquals(UsageRow.Kind.Rest, rows[8].kind)
        assertEquals(3.0, rows[8].value) // c2 + c1
        assertEquals(UsageRow.Kind.Outside, rows[9].kind)
        assertEquals(0, usageRows(emptyList(), null).size)
    }
}
