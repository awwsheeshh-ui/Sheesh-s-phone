package com.awwsheeshh.videopro

import android.Manifest
import android.app.AlertDialog
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.provider.MediaStore
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.GridLayout
import android.widget.GridView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import java.util.Locale
import java.util.concurrent.Executors

private val VP_BG = Color.rgb(7, 9, 12)
private val VP_CARD = Color.rgb(22, 25, 31)
private val VP_CARD_2 = Color.rgb(30, 34, 41)
private val VP_TEXT = Color.rgb(245, 247, 250)
private val VP_MUTED = Color.rgb(151, 158, 169)
private val VP_BLUE = Color.rgb(67, 151, 249)
private val VP_LINE = Color.rgb(44, 49, 58)

/** Session-only listening state. No account, network or cloud service is used by Video Pro. */
object VideoSessionState {
    val recent = LinkedHashMap<String, Long>()
    val positions = HashMap<String, Long>()
    fun mark(uri: String, position: Long = positions[uri] ?: 0L) {
        recent.remove(uri)
        recent[uri] = position
        while (recent.size > 30) recent.remove(recent.keys.first())
    }
}

/** Preferences intentionally live only for this process; the app creates no private data store. */
object VideoPreferences {
    var defaultSpeed = 1f
    var seekSeconds = 10
    var autoHideSeconds = 4
    var continueFromLast = true
    var backgroundPlayback = true
    var subtitleSizeSp = 20
    var subtitleStyle = "White · dark outline"
    var defaultSubtitleTrack = "Auto"
    var defaultView = "Folders"
    var defaultLayout = "Grid"
    var hiddenFiles = false
    var scanExternalStorage = true
    val visibleFields = linkedSetOf("Duration", "Resolution", "File extension", "Size", "Folder path")
}

class MainActivity : AppCompatActivity() {
    private enum class Page { LOCAL, VIDEOS, PLAYLISTS, SEARCH, SETTINGS }
    private enum class LayoutMode { GRID, LIST }
    private enum class ViewMode { ALL, FILES, FOLDERS }

    private data class LocalPlaylist(val name: String, val uris: MutableList<String> = mutableListOf())

    private var page = Page.LOCAL
    private var viewMode = when (VideoPreferences.defaultView) {
        "Files" -> ViewMode.FILES
        "All folders" -> ViewMode.ALL
        else -> ViewMode.FOLDERS
    }
    private var layoutMode = if (VideoPreferences.defaultLayout == "List") LayoutMode.LIST else LayoutMode.GRID
    private var sortKey = "Date"
    private var descending = true
    private var currentFolder = ""
    private var selectedPlaylist: LocalPlaylist? = null
    private var searchTerm = ""
    private var permissionGranted = false
    private var scanning = false
    private var selected = linkedSetOf<String>()
    private val playlists = mutableListOf<LocalPlaylist>()
    private var favouriteUris = linkedSetOf<String>()
    private var sortFieldsOpen = false
    private var sortAdvancedOpen = false
    private var videos = emptyList<VideoItem>()
    private val worker = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private lateinit var root: LinearLayout
    private lateinit var scrollBody: LinearLayout
    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        permissionGranted = granted
        if (granted) loadVideos() else render()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = VP_BG
        window.navigationBarColor = VP_BG
        window.decorView.systemUiVisibility = 0
        permissionGranted = hasVideoPermission()
        render()
        if (permissionGranted) loadVideos()
    }

    private fun hasVideoPermission(): Boolean {
        val p = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_VIDEO else Manifest.permission.READ_EXTERNAL_STORAGE
        return ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED
    }

    private fun askVideoPermission() {
        val p = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_VIDEO else Manifest.permission.READ_EXTERNAL_STORAGE
        permission.launch(p)
    }

    private fun loadVideos() {
        if (scanning) return
        scanning = true
        render()
        worker.execute {
            val result = runCatching { VideoLibrary.scan(this, VideoPreferences.scanExternalStorage) }.getOrElse { emptyList() }
            mainHandler.post {
                videos = if (VideoPreferences.hiddenFiles) result else result.filter { item ->
                    !item.fileName.startsWith('.') && item.relativePath.split('/').none { it.startsWith('.') }
                }
                scanning = false
                permissionGranted = hasVideoPermission()
                render()
            }
        }
    }

    private fun render() {
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(VP_BG) }
        setContentView(root)
        root.addView(makeTopBar(), LinearLayout.LayoutParams(-1, dp(60)))
        val scroll = ScrollView(this).apply { isFillViewport = false; overScrollMode = View.OVER_SCROLL_NEVER }
        scrollBody = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(8), dp(16), dp(20)) }
        scroll.addView(scrollBody)
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        if (!permissionGranted) renderPermission() else when (page) {
            Page.LOCAL -> renderLocal()
            Page.VIDEOS -> renderVideosPage()
            Page.PLAYLISTS -> renderPlaylists()
            Page.SEARCH -> renderSearch()
            Page.SETTINGS -> renderSettings()
        }
        root.addView(makeBottomNav(), LinearLayout.LayoutParams(-1, dp(62)))
    }

    private fun makeTopBar(): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18), 0, dp(12), 0)
        }
        val title = if (selected.isNotEmpty()) "${selected.size} selected" else when {
            page == Page.LOCAL && currentFolder.isNotBlank() -> currentFolder.trimEnd('/').substringAfterLast('/')
            page == Page.LOCAL -> "Folders"
            page == Page.VIDEOS -> "Media Manager"
            page == Page.PLAYLISTS -> selectedPlaylist?.name ?: "Playlists"
            page == Page.SEARCH -> "Search videos"
            else -> "Settings"
        }
        row.addView(label(title, 20, VP_TEXT, true), LinearLayout.LayoutParams(0, -2, 1f))
        if (selected.isNotEmpty()) {
            iconButton("⋮") { showSelectionMenu() }.also { row.addView(it, lp(42, 48)) }
        } else {
            iconButton("⌕") { page = Page.SEARCH; searchTerm = ""; render() }.also { row.addView(it, lp(42, 48)) }
            if (page == Page.LOCAL || page == Page.VIDEOS) {
                iconButton("☷") { showSortSheet() }.also { row.addView(it, lp(42, 48)) }
                iconButton("⋮") { showPageMenu() }.also { row.addView(it, lp(42, 48)) }
            } else if (page == Page.PLAYLISTS && selectedPlaylist == null) {
                iconButton("＋") { createPlaylist() }.also { row.addView(it, lp(42, 48)) }
            } else if (page == Page.SEARCH) {
                iconButton("×") { page = Page.LOCAL; render() }.also { row.addView(it, lp(42, 48)) }
            }
        }
        return row
    }

    private fun makeBottomNav(): View {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(dp(4), dp(3), dp(4), dp(5))
            setBackgroundColor(Color.rgb(10, 12, 16))
        }
        val tabs = listOf(
            Triple(Page.LOCAL, "▦", "Local"), Triple(Page.VIDEOS, "▶", "Video"),
            Triple(Page.PLAYLISTS, "▤", "Playlists"), Triple(Page.SEARCH, "⌕", "Search"),
            Triple(Page.SETTINGS, "⚙", "Settings")
        )
        tabs.forEach { (tab, icon, title) ->
            val active = page == tab
            val cell = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; isClickable = true; isFocusable = true }
            cell.addView(label(icon, 21, if (active) VP_BLUE else VP_MUTED, false), LinearLayout.LayoutParams(-2, dp(26)))
            cell.addView(label(title, 10, if (active) VP_BLUE else VP_MUTED, active), LinearLayout.LayoutParams(-2, dp(20)))
            cell.setOnClickListener { page = tab; selected.clear(); selectedPlaylist = null; currentFolder = ""; showOnlyFavourites = false; render() }
            bar.addView(cell, LinearLayout.LayoutParams(0, -1, 1f))
        }
        return bar
    }

    private fun renderPermission() {
        spacer(46)
        val card = cardColumn()
        card.gravity = Gravity.CENTER_HORIZONTAL
        card.setPadding(dp(22), dp(26), dp(22), dp(24))
        card.addView(label("Your videos stay on your device", 20, VP_TEXT, true))
        spacerIn(card, 10)
        card.addView(label("Video Pro only reads local videos so it can build your library. Nothing is uploaded, streamed, or shown with ads.", 14, VP_MUTED, false))
        spacerIn(card, 20)
        card.addView(actionButton("Allow video access", VP_BLUE) { askVideoPermission() })
        scrollBody.addView(card, LinearLayout.LayoutParams(-1, -2))
    }

    private fun renderLocal() {
        if (currentFolder.isNotBlank()) {
            addSectionHeader("${folderItems().size} videos", "Back to folders") { currentFolder = ""; render() }
            addVideoCollection(folderItems(), scrollBody)
            return
        }
        addSectionHeader("Quick access", "Offline only")
        val chips = horizontal()
        listOf("All videos", "Continue", "Favourites", "Playlists", "Downloads").forEachIndexed { i, title ->
            val pill = pill(title, i == 0)
            pill.setOnClickListener {
                when (title) {
                    "All videos" -> { page = Page.VIDEOS; render() }
                    "Continue" -> { val item = itemByUri(VideoSessionState.recent.keys.lastOrNull()); if (item != null) openPlayer(item) else toast("No recent videos yet") }
                    "Favourites" -> { page = Page.VIDEOS; showOnlyFavourites = true; render() }
                    "Playlists" -> { page = Page.PLAYLISTS; render() }
                    "Downloads" -> { currentFolder = videos.firstOrNull { it.relativePath.contains("Download", true) }?.relativePath.orEmpty(); if (currentFolder.isNotBlank()) render() else toast("No videos in Downloads") }
                }
            }
            chips.addView(pill, lpWrapEnd(8))
        }
        scrollBody.addView(chips)
        val recentItems = VideoSessionState.recent.keys.toList().asReversed().mapNotNull { itemByUri(it) }.take(8)
        if (recentItems.isNotEmpty()) {
            spacer(18)
            addSectionHeader("Local history", "Clear") { VideoSessionState.recent.clear(); VideoSessionState.positions.clear(); render() }
            val row = horizontal()
            recentItems.forEach { item -> row.addView(recentCard(item), lp(132, 112).apply { rightMargin = dp(10) }) }
            scrollBody.addView(row)
        }
        val folders = folderGroups()
        spacer(18)
        addSectionHeader(if (viewMode == ViewMode.FILES) "Videos" else "Folders", "${videos.size} videos")
        when (viewMode) {
            ViewMode.FOLDERS -> addFolderGrid(folders)
            ViewMode.FILES -> addVideoCollection(filteredVideos(), scrollBody)
            ViewMode.ALL -> { addFolderGrid(folders); spacer(14); addVideoCollection(filteredVideos(), scrollBody) }
        }
        floatingPlayButton()
    }

    private fun renderVideosPage() {
        val totalBytes = videos.sumOf { it.sizeBytes }
        val stats = runCatching { StatFs(Environment.getExternalStorageDirectory().path) }
        val totalStorage = stats.getOrNull()?.totalBytes ?: 0L
        val usedStorage = (totalStorage - (stats.getOrNull()?.availableBytes ?: totalStorage)).coerceAtLeast(0L)
        val card = cardColumn()
        card.setPadding(dp(16), dp(15), dp(16), dp(14))
        card.addView(label("Device storage", 15, VP_TEXT, true))
        spacerIn(card, 7)
        card.addView(label("${VideoLibrary.formatBytes(usedStorage)} used${if (totalStorage > 0) " of ${VideoLibrary.formatBytes(totalStorage)}" else ""}", 12, VP_MUTED, false))
        spacerIn(card, 10)
        val progress = View(this).apply { setBackgroundColor(VP_BLUE) }
        val progressFrame = FrameLayout(this).apply { setBackgroundColor(VP_LINE); addView(progress, FrameLayout.LayoutParams(if (totalStorage > 0) (300 * usedStorage / totalStorage).toInt().coerceIn(8, 300) else 70, dp(4))) }
        card.addView(progressFrame, LinearLayout.LayoutParams(-1, dp(4)))
        spacerIn(card, 11)
        card.addView(label("Video  ·  ${VideoLibrary.formatBytes(totalBytes)}  ·  ${videos.size} files", 13, VP_BLUE, true))
        scrollBody.addView(card, LinearLayout.LayoutParams(-1, -2))
        spacer(22)
        addSectionHeader("Haven't played", "${videos.size} videos")
        addVideoCollection(filteredVideos(), scrollBody)
        floatingPlayButton()
    }

    private fun renderPlaylists() {
        if (selectedPlaylist != null) {
            addSectionHeader("${selectedPlaylist!!.uris.size} videos", "All playlists") { selectedPlaylist = null; render() }
            val items = selectedPlaylist!!.uris.mapNotNull { itemByUri(it) }
            addVideoCollection(items, scrollBody)
            return
        }
        if (playlists.isEmpty()) {
            spacer(42)
            val card = cardColumn().apply { setPadding(dp(20), dp(24), dp(20), dp(24)); gravity = Gravity.CENTER }
            card.addView(label("Your playlists", 21, VP_TEXT, true))
            spacerIn(card, 8)
            card.addView(label("Make offline collections from videos already on this device.", 14, VP_MUTED, false))
            spacerIn(card, 18)
            card.addView(actionButton("＋  Create playlist", VP_BLUE) { createPlaylist() })
            scrollBody.addView(card, LinearLayout.LayoutParams(-1, -2))
            return
        }
        playlists.forEach { list ->
            val card = cardColumn().apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(16), dp(12), dp(12), dp(12)); isClickable = true }
            card.addView(label("▤", 27, VP_BLUE, true), LinearLayout.LayoutParams(dp(48), dp(48)))
            val text = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            text.addView(label(list.name, 16, VP_TEXT, true))
            text.addView(label("${list.uris.size} videos", 12, VP_MUTED, false))
            card.addView(text, LinearLayout.LayoutParams(0, -2, 1f))
            card.addView(iconButton("⋮") { showPlaylistMenu(list) }, lp(42, 46))
            card.setOnClickListener { selectedPlaylist = list; render() }
            scrollBody.addView(card, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) })
        }
    }

    private fun renderSearch() {
        val field = EditText(this).apply {
            hint = "Search local videos"
            setHintTextColor(VP_MUTED)
            setTextColor(VP_TEXT)
            textSize = 15f
            setSingleLine(true)
            setPadding(dp(15), dp(10), dp(15), dp(10))
            setBackgroundColor(VP_CARD)
            setText(searchTerm)
        }
        scrollBody.addView(field, LinearLayout.LayoutParams(-1, dp(48)))
        spacer(12)
        val results = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        scrollBody.addView(results)
        field.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                searchTerm = s?.toString().orEmpty()
                populateSearchResults(results)
            }
            override fun afterTextChanged(s: android.text.Editable?) = Unit
        })
        field.requestFocus()
        val imm = getSystemService(INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
        field.postDelayed({ imm.showSoftInput(field, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT) }, 180)
        populateSearchResults(results)
    }

    private fun populateSearchResults(host: LinearLayout) {
        host.removeAllViews()
        val term = searchTerm.trim()
        val matches = if (term.isBlank()) emptyList() else videos.filter { it.title.contains(term, true) || it.fileName.contains(term, true) || it.relativePath.contains(term, true) }
        if (term.isNotBlank()) {
            val header = label("${matches.size} results · on this device", 12, VP_MUTED, false)
            host.addView(header, LinearLayout.LayoutParams(-1, dp(32)))
            addVideoCollection(matches, host)
        }
    }

    private fun renderSettings() {
        val settings = listOf(
            "PLAYER" to listOf("Default speed" to "${VideoPreferences.defaultSpeed}×", "Double-tap seek" to "${VideoPreferences.seekSeconds} seconds", "Auto-hide controls" to if (VideoPreferences.autoHideSeconds == 0) "Never" else "After ${VideoPreferences.autoHideSeconds} seconds", "Continue from last position" to if (VideoPreferences.continueFromLast) "On" else "Off", "Background playback" to if (VideoPreferences.backgroundPlayback) "On" else "Off"),
            "SUBTITLES" to listOf("Subtitle text size" to "${VideoPreferences.subtitleSizeSp} sp", "Subtitle style" to VideoPreferences.subtitleStyle, "Default subtitle track" to VideoPreferences.defaultSubtitleTrack),
            "LIBRARY" to listOf("Default view" to VideoPreferences.defaultView, "Default layout" to VideoPreferences.defaultLayout, "Hidden files" to if (VideoPreferences.hiddenFiles) "On" else "Off", "Media access" to "On device only"),
            "ABOUT" to listOf("Video Pro" to "Version 1.0.0", "Privacy" to "No ads · no network · local only")
        )
        settings.forEach { (heading, rows) ->
            sectionTitle(heading)
            rows.forEach { (name, value) ->
                val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(14), dp(12), dp(14), dp(12)); setBackgroundColor(VP_CARD); isClickable = name != "Privacy" && name != "Video Pro" }
                val texts = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                texts.addView(label(name, 14, VP_TEXT, true))
                texts.addView(label(value, 12, VP_MUTED, false))
                row.addView(texts, LinearLayout.LayoutParams(0, -2, 1f))
                row.addView(label(if (name in listOf("Hidden files", "Background playback")) "◉" else "›", 19, VP_MUTED, false))
                row.setOnClickListener { showPreference(name, value) }
                scrollBody.addView(row, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(1) })
            }
            spacer(12)
        }
    }

    private fun showPreference(name: String, current: String) {
        val options = when (name) {
            "Default speed" -> arrayOf("0.5×", "0.75×", "1.0×", "1.25×", "1.5×", "2.0×")
            "Double-tap seek" -> arrayOf("5 seconds", "10 seconds", "15 seconds", "30 seconds")
            "Auto-hide controls" -> arrayOf("After 2 seconds", "After 4 seconds", "After 8 seconds", "Never")
            "Continue from last position", "Background playback", "Hidden files" -> arrayOf("On", "Off")
            "Subtitle text size" -> arrayOf("16 sp", "18 sp", "20 sp", "22 sp", "26 sp", "30 sp")
            "Subtitle style" -> arrayOf("White · dark outline", "Yellow · dark outline", "White · translucent box")
            "Default subtitle track" -> arrayOf("Auto", "Always off")
            "Default view" -> arrayOf("Folders", "Files", "All folders")
            "Default layout" -> arrayOf("Grid", "List")
            else -> return
        }
        AlertDialog.Builder(this).setTitle(name).setSingleChoiceItems(options, options.indexOf(current).coerceAtLeast(0)) { d, which ->
            val choice = options[which]
            when (name) {
                "Default speed" -> VideoPreferences.defaultSpeed = choice.removeSuffix("×").toFloat()
                "Double-tap seek" -> VideoPreferences.seekSeconds = choice.substringBefore(' ').toInt()
                "Auto-hide controls" -> VideoPreferences.autoHideSeconds = if (choice == "Never") 0 else choice.substringAfter("After ").substringBefore(' ').toInt()
                "Continue from last position" -> VideoPreferences.continueFromLast = choice == "On"
                "Background playback" -> VideoPreferences.backgroundPlayback = choice == "On"
                "Subtitle text size" -> VideoPreferences.subtitleSizeSp = choice.substringBefore(' ').toInt()
                "Subtitle style" -> VideoPreferences.subtitleStyle = choice
                "Default subtitle track" -> VideoPreferences.defaultSubtitleTrack = choice
                "Default view" -> { VideoPreferences.defaultView = choice; viewMode = when (choice) { "Files" -> ViewMode.FILES; "All folders" -> ViewMode.ALL; else -> ViewMode.FOLDERS } }
                "Default layout" -> { VideoPreferences.defaultLayout = choice; layoutMode = if (choice == "List") LayoutMode.LIST else LayoutMode.GRID }
                "Hidden files" -> VideoPreferences.hiddenFiles = choice == "On"
            }
            d.dismiss()
            render()
            if (name == "Hidden files") loadVideos()
        }.setNegativeButton("Cancel", null).show().apply { window?.setBackgroundDrawableResource(android.R.color.transparent) }
    }

    private fun folderItems(): List<VideoItem> = sorted(videos.filter { it.relativePath == currentFolder || it.relativePath.trimEnd('/') == currentFolder.trimEnd('/') })

    private fun folderGroups(): List<Pair<String, List<VideoItem>>> = videos.groupBy { VideoLibrary.folderKey(it.relativePath) }
        .toList().sortedBy { it.first.lowercase(Locale.ROOT) }

    private fun filteredVideos(): List<VideoItem> {
        var result = videos
        if (showOnlyFavourites) result = result.filter { favouriteUris.contains(it.uri.toString()) }
        val playlist = selectedPlaylist
        if (playlist != null) result = result.filter { playlist.uris.contains(it.uri.toString()) }
        return sorted(result)
    }

    private var showOnlyFavourites = false

    private fun sorted(items: List<VideoItem>): List<VideoItem> {
        val comparator = when (sortKey) {
            "Name", "Title" -> compareBy<VideoItem> { it.title.lowercase(Locale.ROOT) }
            "Played time" -> compareBy { VideoSessionState.recent.keys.indexOf(it.uri.toString()) }
            "Status" -> compareBy<VideoItem> { if (VideoSessionState.positions.containsKey(it.uri.toString())) 1 else 0 }
            "Length" -> compareBy { it.durationMs }
            "Size" -> compareBy { it.sizeBytes }
            "Resolution" -> compareBy { it.width.toLong() * it.height }
            "Path" -> compareBy<VideoItem> { it.relativePath.lowercase(Locale.ROOT) }
            "Type" -> compareBy<VideoItem> { it.extension }
            else -> compareBy { it.dateAdded }
        }
        return if (descending) items.sortedWith(comparator.reversed()) else items.sortedWith(comparator)
    }

    private fun addFolderGrid(folders: List<Pair<String, List<VideoItem>>>) {
        if (folders.isEmpty()) { emptyState("No videos found", "Allow access or add local videos to this device."); return }
        val grid = GridLayout(this).apply { columnCount = 3; useDefaultMargins = false }
        folders.forEach { (path, items) ->
            val tile = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding(dp(4), dp(10), dp(4), dp(9)); isClickable = true }
            tile.addView(label("▰", 44, Color.rgb(119, 128, 142), true), LinearLayout.LayoutParams(-1, dp(55)).apply { gravity = Gravity.CENTER })
            tile.addView(label(path.trimEnd('/').substringAfterLast('/').ifBlank { "Internal storage" }, 12, VP_TEXT, true), LinearLayout.LayoutParams(-1, dp(18)))
            tile.addView(label("${items.size} videos", 10, VP_MUTED, false), LinearLayout.LayoutParams(-1, dp(17)))
            tile.setOnClickListener { currentFolder = path; render() }
            tile.setOnLongClickListener { showFolderMenu(path, items); true }
            val p = GridLayout.LayoutParams().apply { width = 0; height = dp(105); columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f); setMargins(dp(2), dp(2), dp(2), dp(2)) }
            grid.addView(tile, p)
        }
        scrollBody.addView(grid, LinearLayout.LayoutParams(-1, -2))
    }

    private fun addVideoCollection(items: List<VideoItem>, host: LinearLayout) {
        if (items.isEmpty()) { emptyStateInto(host, if (videos.isEmpty()) "No local videos yet" else "Nothing to show", "Search, sort, or add a video file on your device."); return }
        if (layoutMode == LayoutMode.GRID) {
            val grid = GridLayout(this).apply { columnCount = 2; useDefaultMargins = false }
            items.forEach { item ->
                val tile = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(5), dp(5), dp(5), dp(8)); isClickable = true; setBackgroundColor(if (selected.contains(item.uri.toString())) VP_CARD_2 else VP_BG) }
                val thumb = imageView().apply { scaleType = ImageView.ScaleType.CENTER_CROP; setBackgroundColor(VP_CARD_2) }
                loadThumb(thumb, item)
                val frame = FrameLayout(this).apply { addView(thumb, FrameLayout.LayoutParams(-1, dp(112))) }
                if ("Duration" in VideoPreferences.visibleFields) {
                    val duration = label(VideoLibrary.formatDuration(item.durationMs), 10, Color.WHITE, true).apply { setPadding(dp(5), dp(2), dp(5), dp(2)); setBackgroundColor(Color.argb(190, 0, 0, 0)) }
                    frame.addView(duration, FrameLayout.LayoutParams(-2, dp(20), Gravity.BOTTOM or Gravity.END).apply { rightMargin = dp(5); bottomMargin = dp(5) })
                }
                tile.addView(frame, LinearLayout.LayoutParams(-1, dp(112)))
                tile.addView(label(item.title, 13, VP_TEXT, true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(-1, dp(24)))
                tile.addView(label(videoMetadata(item), 10, VP_MUTED, false).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }, LinearLayout.LayoutParams(-1, dp(17)))
                tile.setOnClickListener { onVideoTap(item) }
                tile.setOnLongClickListener { onVideoLongPress(item); true }
                val p = GridLayout.LayoutParams().apply { width = 0; height = dp(167); columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f); setMargins(dp(2), dp(3), dp(2), dp(3)) }
                grid.addView(tile, p)
            }
            host.addView(grid, LinearLayout.LayoutParams(-1, -2))
        } else {
            items.forEach { item ->
                val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(6), dp(7), dp(6), dp(7)); setBackgroundColor(if (selected.contains(item.uri.toString())) VP_CARD_2 else VP_BG); isClickable = true }
                val thumb = imageView().apply { scaleType = ImageView.ScaleType.CENTER_CROP; setBackgroundColor(VP_CARD_2) }
                loadThumb(thumb, item)
                row.addView(thumb, LinearLayout.LayoutParams(dp(90), dp(60)))
                val detail = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(12), 0, dp(4), 0) }
                detail.addView(label(item.title, 14, VP_TEXT, true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END })
                detail.addView(label(videoMetadata(item), 10, VP_MUTED, false).apply { maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END })
                row.addView(detail, LinearLayout.LayoutParams(0, -2, 1f))
                row.addView(iconButton("⋮") { showVideoMenu(item) }, lp(42, 48))
                row.setOnClickListener { onVideoTap(item) }
                row.setOnLongClickListener { onVideoLongPress(item); true }
                host.addView(row, LinearLayout.LayoutParams(-1, dp(76)))
                val line = View(this).apply { setBackgroundColor(Color.rgb(25, 28, 33)) }
                host.addView(line, LinearLayout.LayoutParams(-1, dp(1)))
            }
        }
    }

    private fun recentCard(item: VideoItem): View {
        val card = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(VP_CARD); isClickable = true }
        val thumb = imageView().apply { scaleType = ImageView.ScaleType.CENTER_CROP; setBackgroundColor(VP_CARD_2) }
        loadThumb(thumb, item)
        card.addView(thumb, LinearLayout.LayoutParams(-1, dp(68)))
        card.addView(label(item.title, 11, VP_TEXT, true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END; setPadding(dp(6), dp(4), dp(6), 0) })
        card.addView(label(VideoLibrary.formatDuration(item.durationMs), 9, VP_MUTED, false).apply { setPadding(dp(6), 0, dp(6), dp(3)) })
        card.setOnClickListener { openPlayer(item) }
        return card
    }

    private fun videoMetadata(item: VideoItem): String = buildList {
        val fields = VideoPreferences.visibleFields
        if ("Duration" in fields) add(VideoLibrary.formatDuration(item.durationMs))
        if ("Resolution" in fields) add(item.resolution)
        if ("File extension" in fields && item.extension.isNotBlank()) add(item.extension)
        if ("Size" in fields) add(VideoLibrary.formatBytes(item.sizeBytes))
        if ("Folder path" in fields) add(item.relativePath.ifBlank { "On device" }.trimEnd('/'))
    }.joinToString(" · ")

    private fun floatingPlayButton() {
        if (videos.isEmpty()) return
        val fab = label("▶", 21, Color.WHITE, true).apply {
            gravity = Gravity.CENTER
            setBackgroundColor(VP_BLUE)
            elevation = dp(8).toFloat()
            isClickable = true
            setOnClickListener { openPlayer(filteredVideos().firstOrNull() ?: videos.first()) }
        }
        val wrap = FrameLayout(this).apply { addView(fab, FrameLayout.LayoutParams(dp(56), dp(56), Gravity.END or Gravity.BOTTOM).apply { rightMargin = dp(4); bottomMargin = dp(8) }) }
        scrollBody.addView(wrap, LinearLayout.LayoutParams(-1, dp(72)))
    }

    private fun onVideoTap(item: VideoItem) {
        val key = item.uri.toString()
        if (selected.isNotEmpty()) { if (!selected.add(key)) selected.remove(key); render() } else openPlayer(item)
    }

    private fun onVideoLongPress(item: VideoItem) {
        if (!selected.add(item.uri.toString())) selected.remove(item.uri.toString())
        render()
        if (selected.isNotEmpty()) toast("${selected.size} selected")
    }

    private fun openPlayer(item: VideoItem, queueOverride: List<VideoItem>? = null) {
        val queue = (queueOverride ?: when {
            selected.isNotEmpty() -> videos.filter { it.uri.toString() in selected }
            page == Page.LOCAL && currentFolder.isNotBlank() -> folderItems()
            else -> filteredVideos()
        }).ifEmpty { listOf(item) }
        val index = queue.indexOfFirst { it.uri == item.uri }.coerceAtLeast(0)
        val intent = Intent(this, VideoPlayerActivity::class.java)
            .putExtra(VideoPlayerActivity.EXTRA_URI, item.uri.toString())
            .putExtra(VideoPlayerActivity.EXTRA_TITLE, item.title)
            .putExtra(VideoPlayerActivity.EXTRA_DURATION, item.durationMs)
            .putStringArrayListExtra(VideoPlayerActivity.EXTRA_QUEUE_URIS, ArrayList(queue.map { it.uri.toString() }))
            .putStringArrayListExtra(VideoPlayerActivity.EXTRA_QUEUE_TITLES, ArrayList(queue.map { it.title }))
            .putExtra(VideoPlayerActivity.EXTRA_INDEX, index)
            .putExtra(VideoPlayerActivity.EXTRA_RESUME_POSITION, VideoSessionState.positions[item.uri.toString()] ?: 0L)
            .putExtra(VideoPlayerActivity.EXTRA_SHOW_CONTINUE, VideoPreferences.continueFromLast)
            .putExtra(VideoPlayerActivity.EXTRA_BACKGROUND_PLAYBACK, VideoPreferences.backgroundPlayback)
            .putExtra(VideoPlayerActivity.EXTRA_DEFAULT_SPEED, VideoPreferences.defaultSpeed)
            .putExtra(VideoPlayerActivity.EXTRA_SEEK_SECONDS, VideoPreferences.seekSeconds)
            .putExtra(VideoPlayerActivity.EXTRA_AUTOHIDE_SECONDS, VideoPreferences.autoHideSeconds)
            .putExtra(VideoPlayerActivity.EXTRA_SUBTITLE_SIZE_SP, VideoPreferences.subtitleSizeSp)
            .putExtra(VideoPlayerActivity.EXTRA_DEFAULT_SUBTITLE_TRACK, VideoPreferences.defaultSubtitleTrack)
        startActivityForResult(intent, REQUEST_PLAYER)
    }

    private fun addSectionHeader(title: String, trailing: String? = null, action: (() -> Unit)? = null) {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(4), 0, dp(8)) }
        row.addView(label(title, 16, VP_TEXT, true), LinearLayout.LayoutParams(0, -2, 1f))
        if (trailing != null) {
            val end = label(trailing, 11, if (action != null) VP_BLUE else VP_MUTED, false).apply { gravity = Gravity.CENTER_VERTICAL; isClickable = action != null; setOnClickListener { action?.invoke() } }
            row.addView(end)
        }
        scrollBody.addView(row, LinearLayout.LayoutParams(-1, dp(35)))
    }

    private fun sectionTitle(text: String) {
        scrollBody.addView(label(text, 11, VP_BLUE, true).apply { letterSpacing = .12f; setPadding(dp(3), dp(8), 0, dp(8)) }, LinearLayout.LayoutParams(-1, dp(35)))
    }

    private fun emptyState(title: String, desc: String) = emptyStateInto(scrollBody, title, desc)
    private fun emptyStateInto(host: LinearLayout, title: String, desc: String) {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(22), dp(27), dp(22), dp(27)); setBackgroundColor(VP_CARD) }
        box.addView(label(title, 16, VP_TEXT, true))
        box.addView(label(desc, 12, VP_MUTED, false).apply { gravity = Gravity.CENTER; setPadding(0, dp(5), 0, 0) })
        host.addView(box, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8); bottomMargin = dp(8) })
    }

    private fun showSortSheet() {
        val originalViewMode = viewMode
        val originalLayoutMode = layoutMode
        val originalSortKey = sortKey
        val originalDescending = descending
        lateinit var dialog: AlertDialog
        val shell = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(12), dp(20), dp(18)); setBackgroundColor(VP_CARD) }
        val handle = View(this).apply { setBackgroundColor(Color.rgb(89, 95, 105)) }
        shell.addView(handle, LinearLayout.LayoutParams(dp(42), dp(4)).apply { gravity = Gravity.CENTER; bottomMargin = dp(12) })
        shell.addView(label("View Mode                                      Layout", 14, VP_TEXT, true))
        spacerIn(shell, 8)
        val top = GridLayout(this).apply { columnCount = 5 }
        listOf("All folders", "Files", "Folders", "List", "Grid").forEachIndexed { i, name ->
            val active = when (i) {
                0 -> viewMode == ViewMode.ALL
                1 -> viewMode == ViewMode.FILES
                2 -> viewMode == ViewMode.FOLDERS
                3 -> layoutMode == LayoutMode.LIST
                else -> layoutMode == LayoutMode.GRID
            }
            val cell = selectCell(if (i == 0) "▦" else if (i == 3) "☰" else if (i == 4) "▦" else "▱", name, active) {
                if (i < 3) viewMode = ViewMode.values()[i] else layoutMode = if (i == 3) LayoutMode.LIST else LayoutMode.GRID
                dialog.dismiss()
                showSortSheet()
            }
            val p = GridLayout.LayoutParams().apply { width = 0; height = dp(64); columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f) }
            top.addView(cell, p)
        }
        shell.addView(top)
        separator(shell)
        shell.addView(label("Sort", 14, VP_TEXT, true))
        spacerIn(shell, 6)
        val sorts = listOf("Title", "Date", "Played time", "Status", "Length", "Size", "Resolution", "Path", "Frame rate", "Type")
        val sortGrid = GridLayout(this).apply { columnCount = 5 }
        sorts.forEach { sort ->
            val cell = selectCell(sort.take(1), sort, sortKey == sort) {
                if (sort == "Frame rate") {
                    toast("Frame-rate sorting is unavailable because Android does not provide reliable frame-rate metadata for every local video.")
                } else {
                    sortKey = sort
                    dialog.dismiss()
                    showSortSheet()
                }
            }
            sortGrid.addView(cell, GridLayout.LayoutParams().apply { width = 0; height = dp(61); columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f) })
        }
        shell.addView(sortGrid)
        val direction = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER; setPadding(0, dp(7), 0, dp(7)) }
        direction.addView(actionButton("↑  Ascending", if (!descending) VP_BLUE else VP_CARD_2) { descending = false; dialog.dismiss(); showSortSheet() }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { rightMargin = dp(3) })
        direction.addView(actionButton("↓  Descending", if (descending) VP_BLUE else VP_CARD_2) { descending = true; dialog.dismiss(); showSortSheet() }, LinearLayout.LayoutParams(0, dp(40), 1f).apply { leftMargin = dp(3) })
        shell.addView(direction)
        separator(shell)
        val fieldsButton = actionButton(if (sortFieldsOpen) "Fields   ⌃" else "Fields   ⌄", VP_CARD) { sortFieldsOpen = !sortFieldsOpen; dialog.dismiss(); showSortSheet() }
        shell.addView(fieldsButton, LinearLayout.LayoutParams(-1, dp(42)))
        if (sortFieldsOpen) {
            val fields = GridLayout(this).apply { columnCount = 3 }
            listOf("Duration", "Resolution", "File extension", "Size", "Folder path").forEach { field ->
                val active = field in VideoPreferences.visibleFields
                fields.addView(actionButton("${if (active) "☑" else "☐"} $field", if (active) VP_CARD_2 else VP_CARD) {
                    if (!VideoPreferences.visibleFields.add(field)) VideoPreferences.visibleFields.remove(field)
                    dialog.dismiss()
                    showSortSheet()
                }, GridLayout.LayoutParams().apply { width = 0; height = dp(38); columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f) })
            }
            shell.addView(fields)
        }
        shell.addView(actionButton(if (sortAdvancedOpen) "Advanced   ⌃" else "Advanced   ⌄", VP_CARD) { sortAdvancedOpen = !sortAdvancedOpen; dialog.dismiss(); showSortSheet() }, LinearLayout.LayoutParams(-1, dp(42)))
        if (sortAdvancedOpen) {
            shell.addView(actionButton("Show hidden files  ·  ${if (VideoPreferences.hiddenFiles) "On" else "Off"}", VP_CARD_2) {
                VideoPreferences.hiddenFiles = !VideoPreferences.hiddenFiles
                dialog.dismiss(); loadVideos(); showSortSheet()
            }, LinearLayout.LayoutParams(-1, dp(42)))
            shell.addView(actionButton("Scan external storage  ·  ${if (VideoPreferences.scanExternalStorage) "On" else "Off"}", VP_CARD_2) {
                VideoPreferences.scanExternalStorage = !VideoPreferences.scanExternalStorage
                dialog.dismiss(); loadVideos(); showSortSheet()
            }, LinearLayout.LayoutParams(-1, dp(42)))
        }
        val buttons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.END; setPadding(0, dp(10), 0, 0) }
        buttons.addView(actionButton("Cancel", VP_CARD) { viewMode = originalViewMode; layoutMode = originalLayoutMode; sortKey = originalSortKey; descending = originalDescending; dialog.dismiss(); render() }, lp(88, 40))
        buttons.addView(actionButton("Done", VP_BLUE) { dialog.dismiss(); render() }, LinearLayout.LayoutParams(dp(88), dp(40)).apply { leftMargin = dp(8) })
        shell.addView(buttons)
        dialog = AlertDialog.Builder(this).create()
        dialog.setView(shell)
        dialog.window?.setBackgroundDrawableResource(android.R.color.transparent)
        dialog.setOnShowListener { dialog.window?.setLayout((resources.displayMetrics.widthPixels * .92).toInt(), -2); dialog.window?.setGravity(Gravity.BOTTOM) }
        // Keep this as one dialog; each state change closes before opening its refreshed sheet.
        dialog.show()
        dialog.window?.setBackgroundDrawableResource(android.R.color.transparent)
        dialog.window?.setLayout((resources.displayMetrics.widthPixels * .94).toInt(), -2)
        dialog.window?.setGravity(Gravity.BOTTOM)
    }

    private fun showPageMenu() {
        val entries = arrayOf("All videos", "Local folders", "Refresh library", "Select videos", "About Video Pro")
        AlertDialog.Builder(this).setItems(entries) { _, which -> when (which) {
            0 -> { page = Page.VIDEOS; viewMode = ViewMode.FILES; showOnlyFavourites = false; render() }
            1 -> { page = Page.LOCAL; viewMode = ViewMode.FOLDERS; currentFolder = ""; render() }
            2 -> loadVideos()
            3 -> { videos.firstOrNull()?.let { onVideoLongPress(it) } }
            4 -> AlertDialog.Builder(this).setTitle("Video Pro").setMessage("Offline video library and player. No ads, streaming, AI, or network access.").setPositiveButton("OK", null).show()
        } }.show()
    }

    private fun showVideoMenu(item: VideoItem) {
        val entries = arrayOf("Play", if (favouriteUris.contains(item.uri.toString())) "Remove from favourites" else "Add to favourites", "Add to playlist", "Share", "Details", "Select")
        AlertDialog.Builder(this).setTitle(item.title).setItems(entries) { _, which -> when (which) {
            0 -> openPlayer(item)
            1 -> { if (!favouriteUris.add(item.uri.toString())) favouriteUris.remove(item.uri.toString()); render() }
            2 -> choosePlaylist(item)
            3 -> shareVideo(item)
            4 -> showDetails(item)
            5 -> onVideoLongPress(item)
        } }.show()
    }

    private fun showFolderMenu(path: String, items: List<VideoItem>) {
        AlertDialog.Builder(this).setTitle(path.trimEnd('/').substringAfterLast('/')).setItems(arrayOf("Open folder", "Play all", "Sort videos")) { _, which -> when (which) {
            0 -> { currentFolder = path; render() }
            1 -> items.firstOrNull()?.let { openPlayer(it, items) }
            2 -> showSortSheet()
        } }.show()
    }

    private fun showSelectionMenu() {
        val entries = arrayOf("Play selected", "Add to playlist", "Share selected", "Delete selected", "Select all", "Clear selection")
        AlertDialog.Builder(this).setTitle("${selected.size} videos selected").setItems(entries) { _, which -> when (which) {
            0 -> videos.firstOrNull { selected.contains(it.uri.toString()) }?.let { openPlayer(it, videos.filter { video -> video.uri.toString() in selected }) }
            1 -> choosePlaylist(videos.firstOrNull { selected.contains(it.uri.toString()) })
            2 -> shareSelection()
            3 -> deleteSelection()
            4 -> { selected = videos.mapTo(linkedSetOf()) { it.uri.toString() }; render() }
            5 -> { selected.clear(); render() }
        } }.show()
    }

    private fun showPlaylistMenu(playlist: LocalPlaylist) {
        AlertDialog.Builder(this).setTitle(playlist.name).setItems(arrayOf("Open", "Rename", "Delete")) { _, which -> when (which) {
            0 -> { selectedPlaylist = playlist; render() }
            1 -> renamePlaylist(playlist)
            2 -> { playlists.remove(playlist); render() }
        } }.show()
    }

    private fun showDetails(item: VideoItem) {
        AlertDialog.Builder(this).setTitle(item.title).setMessage("${item.fileName}\n\n${item.mimeType}\n${item.resolution}\n${VideoLibrary.formatDuration(item.durationMs)}\n${VideoLibrary.formatBytes(item.sizeBytes)}\n${item.relativePath.ifBlank { "On device" }}")
            .setPositiveButton("Play") { _, _ -> openPlayer(item) }.setNegativeButton("Close", null).show()
    }

    private fun createPlaylist() {
        val field = EditText(this).apply { hint = "Playlist name"; setTextColor(VP_TEXT); setHintTextColor(VP_MUTED) }
        AlertDialog.Builder(this).setTitle("New playlist").setView(field).setNegativeButton("Cancel", null).setPositiveButton("Create") { _, _ ->
            val name = field.text.toString().trim()
            if (name.isNotBlank()) { playlists += LocalPlaylist(name); render() } else toast("Enter a playlist name")
        }.show()
    }

    private fun renamePlaylist(playlist: LocalPlaylist) {
        val field = EditText(this).apply { setText(playlist.name); setTextColor(VP_TEXT) }
        AlertDialog.Builder(this).setTitle("Rename playlist").setView(field).setNegativeButton("Cancel", null).setPositiveButton("Save") { _, _ ->
            val i = playlists.indexOf(playlist)
            if (i >= 0 && field.text.toString().isNotBlank()) playlists[i] = playlist.copy(name = field.text.toString().trim())
            render()
        }.show()
    }

    private fun choosePlaylist(item: VideoItem?) {
        if (playlists.isEmpty()) { createPlaylist(); toast("Create a playlist, then add videos from their menu"); return }
        AlertDialog.Builder(this).setTitle("Add to playlist").setItems(playlists.map { it.name }.toTypedArray()) { _, which ->
            val list = playlists[which]
            val candidates = if (selected.isNotEmpty()) videos.filter { selected.contains(it.uri.toString()) } else listOfNotNull(item)
            candidates.forEach { if (it.uri.toString() !in list.uris) list.uris += it.uri.toString() }
            toast("Added ${candidates.size} video${if (candidates.size == 1) "" else "s"} to ${list.name}")
            selected.clear(); render()
        }.show()
    }

    private fun shareVideo(item: VideoItem) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = item.mimeType.ifBlank { "video/*" }
            putExtra(Intent.EXTRA_STREAM, item.uri)
            clipData = ClipData.newUri(contentResolver, item.title, item.uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        runCatching { startActivity(Intent.createChooser(send, "Share video")) }.onFailure { toast("Could not share this video") }
    }

    private fun shareSelection() {
        val items = videos.filter { it.uri.toString() in selected }
        if (items.isEmpty()) return
        if (items.size == 1) { shareVideo(items.first()); return }
        val streams = ArrayList(items.map { it.uri })
        val clips = ClipData.newUri(contentResolver, "Video Pro selection", streams.first()).apply {
            streams.drop(1).forEach { addItem(ClipData.Item(it)) }
        }
        val send = Intent(Intent.ACTION_SEND_MULTIPLE).apply {
            type = "video/*"
            putParcelableArrayListExtra(Intent.EXTRA_STREAM, streams)
            clipData = clips
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        runCatching { startActivity(Intent.createChooser(send, "Share videos")) }.onFailure { toast("Could not share these videos") }
    }

    private fun deleteSelection() {
        val targets = videos.filter { selected.contains(it.uri.toString()) }
        if (targets.isEmpty()) return
        AlertDialog.Builder(this).setTitle("Delete ${targets.size} video${if (targets.size == 1) "" else "s"}?")
            .setMessage("This removes the original file from your device.")
            .setNegativeButton("Cancel", null).setPositiveButton("Continue") { _, _ ->
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    runCatching { startIntentSenderForResult(MediaStore.createDeleteRequest(contentResolver, targets.map { it.uri }).intentSender, REQUEST_DELETE, null, 0, 0, 0) }
                        .onFailure { toast("Android could not open the delete confirmation") }
                } else {
                    var deleted = 0
                    targets.forEach { item -> runCatching { if (contentResolver.delete(item.uri, null, null) > 0) deleted++ } }
                    toast("Deleted $deleted video${if (deleted == 1) "" else "s"}")
                    selected.clear(); loadVideos()
                }
            }.show()
    }

    @Deprecated("Android MediaStore delete confirmation result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_DELETE) { selected.clear(); loadVideos() }
        if (requestCode == REQUEST_PLAYER && data != null) {
            val uri = data.getStringExtra(VideoPlayerActivity.RESULT_URI)
            val position = data.getLongExtra(VideoPlayerActivity.RESULT_POSITION, 0L)
            if (uri != null) { VideoSessionState.positions[uri] = position; VideoSessionState.mark(uri, position) }
            render()
        }
    }

    private fun itemByUri(uri: String?): VideoItem? = if (uri == null) null else videos.firstOrNull { it.uri.toString() == uri }

    private fun loadThumb(view: ImageView, item: VideoItem) {
        view.tag = item.uri.toString()
        worker.execute {
            val bitmap: Bitmap? = VideoLibrary.thumbnail(this, item)
            mainHandler.post { if (view.tag == item.uri.toString() && bitmap != null) view.setImageBitmap(bitmap) }
        }
    }

    private fun selectCell(icon: String, name: String, active: Boolean, action: () -> Unit): View {
        val cell = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; isClickable = true; setOnClickListener { action(); render() } }
        cell.addView(label(icon, 20, if (active) VP_BLUE else VP_TEXT, true), LinearLayout.LayoutParams(-2, dp(28)))
        cell.addView(label(name, 9, if (active) VP_BLUE else VP_MUTED, active), LinearLayout.LayoutParams(-1, dp(20)))
        return cell
    }

    private fun pill(text: String, active: Boolean): TextView = label(text, 12, if (active) VP_BLUE else VP_TEXT, active).apply {
        gravity = Gravity.CENTER
        setPadding(dp(14), 0, dp(14), 0)
        setBackgroundColor(if (active) Color.rgb(19, 38, 62) else VP_CARD)
    }

    private fun actionButton(text: String, color: Int, action: () -> Unit): TextView = label(text, 13, if (color == VP_BLUE) Color.WHITE else VP_TEXT, true).apply {
        gravity = Gravity.CENTER
        setBackgroundColor(color)
        isClickable = true
        setOnClickListener { action() }
        minHeight = dp(40)
    }

    private fun iconButton(text: String, action: () -> Unit): TextView = label(text, 23, VP_TEXT, false).apply {
        gravity = Gravity.CENTER
        isClickable = true
        isFocusable = true
        setOnClickListener { action() }
    }

    private fun label(text: String, size: Int, color: Int, bold: Boolean): TextView = TextView(this).apply {
        this.text = text
        textSize = size.toFloat()
        setTextColor(color)
        if (bold) setTypeface(typeface, Typeface.BOLD)
        gravity = Gravity.CENTER_VERTICAL
        includeFontPadding = false
    }

    private fun imageView(): ImageView = ImageView(this)
    private fun cardColumn(): LinearLayout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(VP_CARD) }
    private fun horizontal(): LinearLayout = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
    private fun separator(host: LinearLayout) { host.addView(View(this).apply { setBackgroundColor(VP_LINE) }, LinearLayout.LayoutParams(-1, dp(1)).apply { topMargin = dp(8); bottomMargin = dp(9) }) }
    private fun spacer(height: Int) { scrollBody.addView(View(this), LinearLayout.LayoutParams(1, dp(height))) }
    private fun spacerIn(host: LinearLayout, height: Int) { host.addView(View(this), LinearLayout.LayoutParams(1, dp(height))) }
    private fun lp(width: Int, height: Int): LinearLayout.LayoutParams = LinearLayout.LayoutParams(dp(width), dp(height))
    private fun lpWrapEnd(margin: Int): LinearLayout.LayoutParams = LinearLayout.LayoutParams(-2, dp(38)).apply { rightMargin = dp(margin) }
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density + .5f).toInt()
    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()

    override fun onBackPressed() {
        if (selected.isNotEmpty()) { selected.clear(); render(); return }
        if (currentFolder.isNotBlank()) { currentFolder = ""; render(); return }
        if (page == Page.SEARCH || page == Page.SETTINGS || page == Page.PLAYLISTS || page == Page.VIDEOS) { page = Page.LOCAL; selectedPlaylist = null; showOnlyFavourites = false; render(); return }
        super.onBackPressed()
    }

    override fun onDestroy() {
        worker.shutdown()
        super.onDestroy()
    }

    companion object {
        private const val REQUEST_PLAYER = 8101
        private const val REQUEST_DELETE = 8102
    }
}
