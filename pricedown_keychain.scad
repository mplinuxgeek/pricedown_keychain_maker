// Pricedown name keychain: name + row of "wanted" stars
// Layers (bottom to top):
//   1. black base      - outer silhouette + key ring tab
//   2. white outline   - thick white border around whole design
//   3. black inline    - thin black border around letters/stars
//   4. white text + yellow stars on top
//
// Multi-color printing: render/export each `part` separately
// ("black", "white", "yellow") as STL and load them as one multi-part object.
// Parts never overlap, so the slicer can assign one filament per part.
//
// Font: "Pricedown Bl.otf" loaded from this file's directory.
// Any heavy font works: e.g. "Anton", "Impact", "Montserrat:style=Black".

use <Pricedown Bl.otf>

/* [Text] */
name          = "Daniel";
font          = "Pricedown:style=Black";
text_size     = 16;     // cap height-ish, mm
text_spacing  = 0.95;   // letter spacing factor
fit_text      = "grow"; // [off, grow, always]
// grow:   short names are scaled up to span the star row; long names untouched
// always: name always scaled to exactly span the star row
// Exact width needs OpenSCAD's textmetrics() (dev snapshot, enable
// Preferences > Features > textmetrics). Without it, "grow" decides using
// an estimate (char_w) and then still scales exactly via resize().
char_w        = 0.6;    // fallback estimate: glyph width / text_size

/* [Stars] */
star_count    = 5;
star_size     = 13;     // outer diameter, mm
star_pitch    = 14.5;   // centre-to-centre distance, mm
star_x        = 8;      // x of first star centre
star_y        = -9;     // y of star row centre (text baseline = 0)
star_tilt     = 0;      // rotation of every star, degrees
star_round    = 0.8;    // corner rounding radius

/* [Outlines] */
inline_w      = 0.8;    // thin black border around letters/stars
white_w       = 1.6;    // white border width
outer_w       = 2.4;    // outer black border width
outline_mode  = "contour"; // [contour, filled]
// contour: outlines hug each letter/star, notches between stars stay open
// filled:  gaps between letters/stars filled into one smooth blob
close_r       = 2.5;    // gap fill radius in "filled" mode
contour_close = 0.4;    // tiny gap fill in "contour" mode (removes slivers)

/* [Layer heights] */
base_h        = 2.0;    // black base
white_h       = 0.6;    // white outline layer
inline_h      = 0.6;    // black inline layer
top_h         = 0.8;    // text + stars

/* [Key ring] */
ring_enable   = true;
ring_gap      = 1.0;    // clearance from hole edge to outer outline edge
ring_y        = 11;     // height of ring centre (text baseline = 0)
ring_d        = 9;
hole_d        = 4;
ring_merge    = 3;      // how far the tab runs into the body

/* [Output] */
part          = "all"; // [all, black, white, yellow]

/* [Hidden] */
$fn = 48;
eps = 0.01;

z_white  = base_h;
z_inline = z_white + white_h;
z_top    = z_inline + inline_h;

// ---------- 2D shapes ----------

module name_raw()
    text(name, size = text_size, font = font, spacing = text_spacing,
         halign = "left", valign = "baseline");

// star row extent
row_left = star_x - star_size / 2;
row_w    = (star_count - 1) * star_pitch + star_size;

// measured text width (undef when textmetrics() is unavailable)
tm       = textmetrics(name, size = text_size, font = font,
                       spacing = text_spacing);
has_tm   = !is_undef(tm);
text_w   = has_tm ? tm.size.x
                  : len(name) * text_size * char_w * text_spacing;
ink_left = has_tm ? tm.position.x : 0;

do_fit = fit_text == "always" || (fit_text == "grow" && text_w < row_w);

module name_2d()
    if (do_fit)
        // align ink to star row left edge, then scale uniformly to row width
        translate([row_left, 0])
            resize([row_w, 0], auto = true)
                translate([-ink_left, 0]) name_raw();
    else
        name_raw();

module star_2d(d) {
    ro = d / 2;
    ri = ro * 0.5;
    offset(r = star_round) offset(delta = -star_round)
        polygon([for (i = [0:9])
            let (r = i % 2 == 0 ? ro : ri, a = 90 + i * 36)
            [r * cos(a), r * sin(a)]]);
}

module stars_2d()
    for (i = [0:star_count - 1])
        translate([star_x + i * star_pitch, star_y])
            rotate(star_tilt)
                star_2d(star_size);

module design_2d() { name_2d(); stars_2d(); }

gap_r = outline_mode == "filled" ? close_r : contour_close;

// grow outline by w, then close gaps up to radius c
module outline_2d(w, c = gap_r)
    offset(r = -c) offset(r = w + c) design_2d();

outline_total = inline_w + white_w + outer_w;
// hole sits fully outside the outline, left of the text
ring_pos = [-(outline_total + ring_gap + hole_d / 2), ring_y];

// U-shaped tab: round end around the hole, straight sides running
// ring_merge mm into the body so it joins solidly
module ring_tab_2d()
    if (ring_enable)
        hull() {
            translate(ring_pos) circle(d = ring_d);
            translate([-outline_total + ring_merge - eps, ring_y - ring_d / 2])
                square([eps, ring_d]);
        }

module ring_hole_2d()
    if (ring_enable) translate(ring_pos) circle(d = hole_d);

// ---------- 3D layers ----------

module black_part() {
    // base
    linear_extrude(base_h)
        difference() {
            union() {
                outline_2d(outline_total);
                ring_tab_2d();
            }
            ring_hole_2d();
        }
    // thin inline around letters
    translate([0, 0, z_inline])
        linear_extrude(inline_h)
            outline_2d(inline_w, gap_r * 0.4);
}

module white_part() {
    translate([0, 0, z_white])
        linear_extrude(white_h)
            outline_2d(inline_w + white_w);
    translate([0, 0, z_top])
        linear_extrude(top_h)
            difference() { name_2d(); offset(delta = eps) stars_2d(); }
}

module yellow_part()
    translate([0, 0, z_top])
        linear_extrude(top_h) stars_2d();

// ---------- output ----------

if (part == "all") {
    color("#111")    black_part();
    color("white")   white_part();
    color("#f5c800") yellow_part();
} else if (part == "black")  black_part();
else if (part == "white")    white_part();
else if (part == "yellow")   yellow_part();
