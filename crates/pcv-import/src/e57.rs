use e57::{CartesianCoordinate, Point};

use crate::RawPoint;

pub fn raw_point_from_e57(point: Point) -> Option<RawPoint> {
    let CartesianCoordinate::Valid { x, y, z } = point.cartesian else {
        return None;
    };
    let color = point
        .color
        .map(|c| {
            [
                normalize_unit_to_u16(c.red),
                normalize_unit_to_u16(c.green),
                normalize_unit_to_u16(c.blue),
            ]
        })
        .unwrap_or([0, 0, 0]);
    let intensity = point.intensity.map(normalize_unit_to_u16).unwrap_or(0);
    Some(RawPoint {
        x,
        y,
        z,
        color,
        intensity,
    })
}

fn normalize_unit_to_u16(value: f32) -> u16 {
    (value.clamp(0.0, 1.0) * f32::from(u16::MAX)).round() as u16
}

#[cfg(test)]
mod tests {
    use e57::{CartesianCoordinate, Color, Point};

    use super::raw_point_from_e57;
    use crate::RawPoint;

    fn point(
        cartesian: CartesianCoordinate,
        color: Option<Color>,
        intensity: Option<f32>,
    ) -> Point {
        Point {
            cartesian,
            spherical: e57::SphericalCoordinate::Invalid,
            color,
            row: -1,
            column: -1,
            intensity,
        }
    }

    #[test]
    fn invalid_coordinates_are_skipped() {
        assert_eq!(
            raw_point_from_e57(point(CartesianCoordinate::Invalid, None, None)),
            None
        );
    }

    #[test]
    fn unit_color_and_intensity_become_16_bit_with_clamping() {
        let color = Color {
            red: 1.0,
            green: 0.5,
            blue: -0.2,
        };
        let raw = raw_point_from_e57(point(
            CartesianCoordinate::Valid {
                x: 1.0,
                y: 2.0,
                z: 3.0,
            },
            Some(color),
            Some(2.0),
        ));
        assert_eq!(
            raw,
            Some(RawPoint {
                x: 1.0,
                y: 2.0,
                z: 3.0,
                color: [65535, 32768, 0],
                intensity: 65535
            })
        );
    }

    #[test]
    fn missing_color_and_intensity_are_zero() {
        let raw = raw_point_from_e57(point(
            CartesianCoordinate::Valid {
                x: 0.0,
                y: 0.0,
                z: 0.0,
            },
            None,
            None,
        ));
        assert_eq!(raw, Some(RawPoint::default()));
    }
}
