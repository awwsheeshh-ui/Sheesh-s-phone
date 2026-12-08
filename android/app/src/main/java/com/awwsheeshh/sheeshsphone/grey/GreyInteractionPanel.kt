package com.awwsheeshh.sheeshsphone.grey

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView

/** One tile in GREY's panel. [iconId] selects the gel-bead glyph (see [GreyIconView]). */
class GreyPanelAction(val iconId: String, val label: String, val onClick: () -> Unit)

/** A small pill in the header ("App", "Toolkit", "Stop"). */
class GreyPanelChip(val label: String, val onClick: () -> Unit)

/**
 * GREY's design panel: the companion actions as a sheet of glossy gel beads on
 * a light jelly card. Rumi's panel is a dark card with line icons; GREY's is
 * bright and rounded and uses his own icon set.
 *
 * Pure view construction. The service owns window placement, dismissal and what
 * each action does - the actions are the same ones Rumi's panel offers, so
 * functionality is shared and only the presentation differs.
 */
object GreyInteractionPanel {

    private const val COLUMNS = 3

    fun build(
        context: Context,
        density: Float,
        chips: List<GreyPanelChip>,
        actions: List<GreyPanelAction>,
        dismiss: () -> Unit
    ): LinearLayout {
        fun dp(v: Int) = (v * density).toInt()

        val panel = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(Color.parseColor("#F4FBFF"), Color.parseColor("#C9E5FF"))
            ).apply {
                cornerRadius = dp(26).toFloat()
                setStroke(dp(2), Color.WHITE)
            }
            setPadding(dp(10), dp(9), dp(10), dp(10))
            elevation = dp(10).toFloat()
        }

        val header = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(4), 0, dp(2), dp(6))
        }
        val dot = android.view.View(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#3FA9F5"))
                setStroke(dp(1), Color.WHITE)
            }
        }
        header.addView(dot, LinearLayout.LayoutParams(dp(10), dp(10)).apply { marginEnd = dp(6) })
        header.addView(TextView(context).apply {
            text = "GREY · wobble corner"
            setTextColor(Color.parseColor("#2A5190"))
            textSize = 10f
            paint.isFakeBoldText = true
        }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        for (chip in chips) {
            header.addView(TextView(context).apply {
                text = chip.label
                setTextColor(Color.parseColor("#0F2A5E"))
                textSize = 9.5f
                paint.isFakeBoldText = true
                setPadding(dp(8), dp(3), dp(8), dp(3))
                background = GradientDrawable().apply {
                    cornerRadius = dp(10).toFloat()
                    setColor(Color.parseColor("#B5DBFF"))
                    setStroke(dp(1), Color.WHITE)
                }
                setOnClickListener {
                    dismiss()
                    chip.onClick()
                }
            }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(4) })
        }
        panel.addView(header)

        for (rowStart in actions.indices step COLUMNS) {
            val row = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
            for (col in 0 until COLUMNS) {
                val idx = rowStart + col
                if (idx >= actions.size) break
                val action = actions[idx]
                val tile = LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER
                    minimumHeight = dp(52)
                    setPadding(dp(1), dp(4), dp(1), dp(4))
                    isClickable = true
                    isFocusable = true
                    background = StateListDrawable().apply {
                        addState(
                            intArrayOf(android.R.attr.state_pressed),
                            GradientDrawable().apply { cornerRadius = dp(16).toFloat(); setColor(Color.parseColor("#80FFFFFF")) }
                        )
                        addState(intArrayOf(), GradientDrawable().apply { cornerRadius = dp(16).toFloat(); setColor(Color.TRANSPARENT) })
                    }
                    setOnClickListener {
                        dismiss()
                        action.onClick()
                    }
                }
                tile.addView(
                    GreyIconView(context, action.iconId, GreyIconView.TINTS[idx % GreyIconView.TINTS.size]),
                    LinearLayout.LayoutParams(dp(28), dp(28))
                )
                tile.addView(TextView(context).apply {
                    text = action.label
                    setTextColor(Color.parseColor("#17325C"))
                    textSize = 9.2f
                    paint.isFakeBoldText = true
                    gravity = Gravity.CENTER
                    maxLines = 1
                }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(2) })
                row.addView(tile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    if (col > 0) marginStart = dp(3)
                })
            }
            panel.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                if (rowStart + COLUMNS < actions.size) bottomMargin = dp(3)
            })
        }
        return panel
    }
}
