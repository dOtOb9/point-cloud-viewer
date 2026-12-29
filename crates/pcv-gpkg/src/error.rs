#[derive(Debug, thiserror::Error)]
pub enum GpkgError {
    #[error("書き出す計測がない")]
    NoMeasurements,
    #[error("計測「{name}」の点が足りない（{required} 点以上が要る。渡されたのは {actual} 点）")]
    NotEnoughPoints {
        name: String,
        required: usize,
        actual: usize,
    },
    #[error("計測「{name}」の頂点が足りない（違う位置の頂点が {required} つ以上要る。同じ位置の頂点を1つに数えると {actual} つ）")]
    NotEnoughPositions {
        name: String,
        required: usize,
        actual: usize,
    },
    #[error("計測「{name}」の点が多すぎる（{expected} 点で表す。渡されたのは {actual} 点）")]
    TooManyPoints {
        name: String,
        expected: usize,
        actual: usize,
    },
    #[error("計測「{name}」の座標に、数でない値（NaN か無限大）がある")]
    NonFiniteCoordinate { name: String },
    #[error("計測「{name}」の {column} が、数でない値（NaN か無限大）になっている")]
    NonFiniteValue { name: String, column: &'static str },
    #[error("EPSG コードとして使えない番号: {0}")]
    InvalidEpsg(u32),
    #[error("GeoPackage を作れなかった: {0}")]
    Database(#[from] rusqlite::Error),
}

pub type Result<T> = std::result::Result<T, GpkgError>;
