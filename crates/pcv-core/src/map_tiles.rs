use std::f64::consts::PI;

use serde::{Deserialize, Serialize};

use crate::crs::Crs;

pub const MIN_ZOOM: u32 = 9;
pub const MAX_ZOOM: u32 = 18;
pub const MAX_TILES: usize = 160;

const TILE_PIXELS: f64 = 256.0;
const EARTH_CIRCUMFERENCE_M: f64 = 2.0 * PI * 6_378_137.0;
const MAX_VIEW_EXTENT_M: f64 = 1_000_000.0;
const VIEW_SAMPLES_PER_SIDE: usize = 9;

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapView {
    pub epsg: u32,
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
    pub units_per_pixel: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MapTile {
    pub zoom: u32,
    pub x: u32,
    pub y: u32,
    pub corners: [f64; 8],
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MapTileCover {
    pub supported: bool,
    pub tiles: Vec<MapTile>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct TilePosition {
    x: f64,
    y: f64,
}

fn lat_lon_of_point(crs: &Crs, east: f64, north: f64) -> Option<(f64, f64)> {
    let result = match crs {
        Crs::PlaneRectangular(crs) => crs.unproject(north, east),
        Crs::Utm(crs) => crs.unproject(east, north),
        Crs::Unknown => return None,
    };
    let usable = result.lat_rad.is_finite()
        && result.lon_rad.is_finite()
        && result.lat_rad.abs() < 85f64.to_radians();
    usable.then_some((result.lat_rad, result.lon_rad))
}

fn point_of_lat_lon(crs: &Crs, lat_rad: f64, lon_rad: f64) -> Option<(f64, f64)> {
    let result = match crs {
        Crs::PlaneRectangular(crs) => crs.project(lat_rad, lon_rad),
        Crs::Utm(crs) => crs.project(lat_rad, lon_rad),
        Crs::Unknown => return None,
    };
    Some((result.y, result.x))
}

fn tile_position(lat_rad: f64, lon_rad: f64, zoom: u32) -> TilePosition {
    let tiles_across = f64::from(1u32 << zoom);
    TilePosition {
        x: (lon_rad / PI + 1.0) / 2.0 * tiles_across,
        y: (1.0 - lat_rad.tan().asinh() / PI) / 2.0 * tiles_across,
    }
}

fn lat_lon_of_tile_position(position: TilePosition, zoom: u32) -> (f64, f64) {
    let tiles_across = f64::from(1u32 << zoom);
    let lon_rad = (position.x / tiles_across * 2.0 - 1.0) * PI;
    let lat_rad = ((1.0 - 2.0 * position.y / tiles_across) * PI).sinh().atan();
    (lat_rad, lon_rad)
}

fn zoom_for(lat_rad: f64, meters_per_pixel: f64) -> u32 {
    let ideal = (EARTH_CIRCUMFERENCE_M * lat_rad.cos() / (TILE_PIXELS * meters_per_pixel)).log2();
    ideal
        .round()
        .clamp(f64::from(MIN_ZOOM), f64::from(MAX_ZOOM)) as u32
}

fn sampled_lat_lons(crs: &Crs, view: &MapView) -> Option<Vec<(f64, f64)>> {
    let last = (VIEW_SAMPLES_PER_SIDE - 1) as f64;
    let along = |min: f64, max: f64, i: usize| min + (max - min) * i as f64 / last;
    let mut samples = Vec::with_capacity(VIEW_SAMPLES_PER_SIDE * VIEW_SAMPLES_PER_SIDE);
    for i in 0..VIEW_SAMPLES_PER_SIDE {
        for j in 0..VIEW_SAMPLES_PER_SIDE {
            let east = along(view.min_x, view.max_x, i);
            let north = along(view.min_y, view.max_y, j);
            samples.push(lat_lon_of_point(crs, east, north)?);
        }
    }
    Some(samples)
}

#[derive(Debug, Clone, Copy)]
struct TileRange {
    zoom: u32,
    min_x: u32,
    max_x: u32,
    min_y: u32,
    max_y: u32,
}

impl TileRange {
    fn around(samples: &[(f64, f64)], zoom: u32) -> TileRange {
        let last_tile = f64::from((1u32 << zoom) - 1);
        let index = |value: f64| value.floor().clamp(0.0, last_tile) as u32;
        let mut min = TilePosition {
            x: f64::INFINITY,
            y: f64::INFINITY,
        };
        let mut max = TilePosition {
            x: f64::NEG_INFINITY,
            y: f64::NEG_INFINITY,
        };
        for &(lat_rad, lon_rad) in samples {
            let position = tile_position(lat_rad, lon_rad, zoom);
            min.x = min.x.min(position.x);
            min.y = min.y.min(position.y);
            max.x = max.x.max(position.x);
            max.y = max.y.max(position.y);
        }
        TileRange {
            zoom,
            min_x: index(min.x),
            max_x: index(max.x),
            min_y: index(min.y),
            max_y: index(max.y),
        }
    }

    fn count(&self) -> usize {
        (self.max_x - self.min_x + 1) as usize * (self.max_y - self.min_y + 1) as usize
    }

    fn center_distance(&self, tile: &MapTile) -> f64 {
        let center_x = f64::from(self.min_x + self.max_x) / 2.0;
        let center_y = f64::from(self.min_y + self.max_y) / 2.0;
        (f64::from(tile.x) - center_x).hypot(f64::from(tile.y) - center_y)
    }
}

fn tile_with_corners(crs: &Crs, zoom: u32, x: u32, y: u32) -> Option<MapTile> {
    let (left, top) = (f64::from(x), f64::from(y));
    let mut corners = [0.0; 8];
    let positions = [
        (left, top),
        (left + 1.0, top),
        (left + 1.0, top + 1.0),
        (left, top + 1.0),
    ];
    for (i, (x, y)) in positions.into_iter().enumerate() {
        let (lat_rad, lon_rad) = lat_lon_of_tile_position(TilePosition { x, y }, zoom);
        let (east, north) = point_of_lat_lon(crs, lat_rad, lon_rad)?;
        corners[i * 2] = east;
        corners[i * 2 + 1] = north;
    }
    Some(MapTile {
        zoom,
        x,
        y,
        corners,
    })
}

fn is_drawable(view: &MapView) -> bool {
    let (width, height) = (view.max_x - view.min_x, view.max_y - view.min_y);
    view.units_per_pixel.is_finite()
        && view.units_per_pixel > 0.0
        && (0.0..=MAX_VIEW_EXTENT_M).contains(&width)
        && (0.0..=MAX_VIEW_EXTENT_M).contains(&height)
}

fn tiles_covering_view(crs: &Crs, view: &MapView) -> Option<Vec<MapTile>> {
    if !is_drawable(view) {
        return None;
    }
    let samples = sampled_lat_lons(crs, view)?;
    let (center_lat, _) = lat_lon_of_point(
        crs,
        (view.min_x + view.max_x) / 2.0,
        (view.min_y + view.max_y) / 2.0,
    )?;
    let range = (MIN_ZOOM..=zoom_for(center_lat, view.units_per_pixel))
        .rev()
        .map(|zoom| TileRange::around(&samples, zoom))
        .find(|range| range.count() <= MAX_TILES)?;
    let mut tiles = Vec::with_capacity(range.count());
    for y in range.min_y..=range.max_y {
        for x in range.min_x..=range.max_x {
            tiles.push(tile_with_corners(crs, range.zoom, x, y)?);
        }
    }
    tiles.sort_by(|a, b| {
        range
            .center_distance(a)
            .total_cmp(&range.center_distance(b))
    });
    Some(tiles)
}

pub fn map_tiles_covering(view: &MapView) -> MapTileCover {
    let crs = Crs::from_epsg(view.epsg);
    MapTileCover {
        supported: crs != Crs::Unknown,
        tiles: tiles_covering_view(&crs, view).unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ZONE_9: u32 = 6677;

    fn view_around(epsg: u32, east: f64, north: f64, width: f64, units_per_pixel: f64) -> MapView {
        MapView {
            epsg,
            min_x: east - width / 2.0,
            min_y: north - width / 2.0,
            max_x: east + width / 2.0,
            max_y: north + width / 2.0,
            units_per_pixel,
        }
    }

    fn shibuya_station() -> (f64, f64) {
        point_of_lat_lon(
            &Crs::from_epsg(ZONE_9),
            35.658f64.to_radians(),
            139.7016f64.to_radians(),
        )
        .unwrap()
    }

    #[test]
    fn the_first_tile_holds_the_place_the_view_looks_at() {
        let (east, north) = shibuya_station();
        let cover = map_tiles_covering(&view_around(ZONE_9, east, north, 100.0, 0.5));
        assert!(cover.supported);
        let tile = &cover.tiles[0];
        let expected = tile_position(35.658f64.to_radians(), 139.7016f64.to_radians(), tile.zoom);
        assert!(cover
            .tiles
            .iter()
            .any(|t| t.x == expected.x.floor() as u32 && t.y == expected.y.floor() as u32));
        assert_eq!(tile.zoom, 18);
    }

    #[test]
    fn tile_numbers_match_the_slippy_map_formula_of_a_known_place() {
        let tokyo_station =
            tile_position(35.681236f64.to_radians(), 139.767125f64.to_radians(), 18);
        assert_eq!(
            (tokyo_station.x.floor(), tokyo_station.y.floor()),
            (232847.0, 103226.0)
        );
    }

    #[test]
    fn corners_go_north_west_north_east_south_east_south_west() {
        let (east, north) = shibuya_station();
        let cover = map_tiles_covering(&view_around(ZONE_9, east, north, 100.0, 0.5));
        let [nw_e, nw_n, ne_e, ne_n, se_e, se_n, sw_e, sw_n] = cover.tiles[0].corners;
        assert!(ne_e > nw_e && se_e > sw_e, "east is to the right");
        assert!(nw_n > sw_n && ne_n > se_n, "north is up");
    }

    #[test]
    fn neighbouring_tiles_share_their_corners_exactly() {
        let (east, north) = shibuya_station();
        let cover = map_tiles_covering(&view_around(ZONE_9, east, north, 600.0, 0.5));
        let tile = &cover.tiles[0];
        let right = cover
            .tiles
            .iter()
            .find(|t| t.x == tile.x + 1 && t.y == tile.y)
            .unwrap();
        assert_eq!(
            tile.corners[2..6],
            [
                right.corners[0],
                right.corners[1],
                right.corners[6],
                right.corners[7]
            ]
        );
    }

    #[test]
    fn the_tiles_cover_every_place_in_the_view() {
        let (east, north) = shibuya_station();
        let view = view_around(ZONE_9, east, north, 3000.0, 2.0);
        let cover = map_tiles_covering(&view);
        let crs = Crs::from_epsg(ZONE_9);
        let zoom = cover.tiles[0].zoom;
        for i in 0..=20 {
            for j in 0..=20 {
                let e = view.min_x + 150.0 * f64::from(i);
                let n = view.min_y + 150.0 * f64::from(j);
                let (lat, lon) = lat_lon_of_point(&crs, e, n).unwrap();
                let p = tile_position(lat, lon, zoom);
                assert!(cover
                    .tiles
                    .iter()
                    .any(|t| t.x == p.x.floor() as u32 && t.y == p.y.floor() as u32));
            }
        }
    }

    #[test]
    fn drawing_a_tile_as_two_flat_triangles_is_off_by_less_than_a_pixel() {
        let crs = Crs::from_epsg(ZONE_9);
        let mut worst_px = 0.0f64;
        for zoom in 14..=18 {
            for (lat, lon) in [(35.658f64, 139.7016f64), (36.3, 138.5), (34.9, 141.0)] {
                let at = tile_position(lat.to_radians(), lon.to_radians(), zoom);
                let tile = tile_with_corners(&crs, zoom, at.x as u32, at.y as u32).unwrap();
                let c = tile.corners;
                let pixel = (c[2] - c[0]).hypot(c[3] - c[1]) / TILE_PIXELS;
                for (u, v) in [
                    (0.5, 0.5),
                    (0.5, 0.0),
                    (0.0, 0.5),
                    (0.25, 0.25),
                    (0.75, 0.75),
                ] {
                    let position = TilePosition {
                        x: f64::from(tile.x) + u,
                        y: f64::from(tile.y) + v,
                    };
                    let (lat, lon) = lat_lon_of_tile_position(position, zoom);
                    let (e, n) = point_of_lat_lon(&crs, lat, lon).unwrap();
                    let on_triangle = |nw: f64, ne: f64, se: f64, sw: f64| {
                        if u >= v {
                            nw + (ne - nw) * u + (se - ne) * v
                        } else {
                            nw + (se - sw) * u + (sw - nw) * v
                        }
                    };
                    let drawn_e = on_triangle(c[0], c[2], c[4], c[6]);
                    let drawn_n = on_triangle(c[1], c[3], c[5], c[7]);
                    worst_px = worst_px.max((e - drawn_e).hypot(n - drawn_n) / pixel);
                }
            }
        }
        println!("worst error inside a tile: {worst_px} px");
        assert!(worst_px < 1.0, "{worst_px}");
    }

    #[test]
    fn a_wide_view_uses_coarser_tiles_instead_of_more_tiles() {
        let (east, north) = shibuya_station();
        for width in [1e3, 1e4, 1e5, 5e5] {
            let cover = map_tiles_covering(&view_around(ZONE_9, east, north, width, 0.01));
            assert!(
                !cover.tiles.is_empty() && cover.tiles.len() <= MAX_TILES,
                "{width}"
            );
        }
    }

    #[test]
    fn a_view_that_is_too_wide_or_broken_has_no_tiles() {
        for view in [
            view_around(ZONE_9, 0.0, 0.0, 5e6, 1e4),
            view_around(ZONE_9, 0.0, 0.0, f64::NAN, 1.0),
            view_around(ZONE_9, 0.0, 0.0, 100.0, 0.0),
        ] {
            let cover = map_tiles_covering(&view);
            assert!(cover.supported && cover.tiles.is_empty());
        }
    }

    #[test]
    fn an_unknown_coordinate_system_is_not_supported() {
        let cover = map_tiles_covering(&view_around(2992, 0.0, 0.0, 100.0, 1.0));
        assert!(!cover.supported && cover.tiles.is_empty());
    }

    #[test]
    fn utm_and_plane_rectangular_points_of_one_place_get_the_same_tile() {
        let (lat, lon) = (35.658f64.to_radians(), 139.7016f64.to_radians());
        let first_tile = |epsg: u32| {
            let (east, north) = point_of_lat_lon(&Crs::from_epsg(epsg), lat, lon).unwrap();
            let cover = map_tiles_covering(&view_around(epsg, east, north, 1.0, 0.5));
            (cover.tiles[0].x, cover.tiles[0].y)
        };
        assert_eq!(first_tile(ZONE_9), first_tile(32654));
    }
}
