package com.awwsheeshh.videopro

import org.junit.Assert.assertEquals
import org.junit.Test

class VideoLibraryTest {
    @Test
    fun formatsDurationsWithHoursOnlyWhenNeeded() {
        assertEquals("0:00", VideoLibrary.formatDuration(0))
        assertEquals("1:05", VideoLibrary.formatDuration(65_000))
        assertEquals("1:00:00", VideoLibrary.formatDuration(3_600_000))
        assertEquals("0:00", VideoLibrary.formatDuration(-1))
    }

    @Test
    fun formatsFileSizesInReadableUnits() {
        assertEquals("512 B", VideoLibrary.formatBytes(512))
        assertEquals("2 KB", VideoLibrary.formatBytes(2L shl 10))
        assertEquals("4 MB", VideoLibrary.formatBytes(4L shl 20))
        assertEquals("1.5 GB", VideoLibrary.formatBytes(1_610_612_736L))
    }

    @Test
    fun usesAnOnDeviceLabelForMissingFolderPaths() {
        assertEquals("Internal storage", VideoLibrary.folderKey(""))
        assertEquals("Movies/Clips", VideoLibrary.folderKey("Movies/Clips/"))
    }
}
