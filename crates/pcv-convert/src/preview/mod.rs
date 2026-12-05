pub mod channel;
pub mod feed;
pub mod store;

use copc_core::LasPointRecord;

pub use channel::PreviewChannel;
pub use feed::PreviewFeed;
pub use store::{
    PreviewNode, PreviewPoint, PreviewReadError, PreviewReplacement, PreviewSource, PreviewStore,
    PreviewUpdate,
};

pub const DESKTOP_PREVIEW_POINT_CAP: u64 = 4_000_000;

pub trait PreviewSink {
    fn begin(&mut self, source: &PreviewSource);
    fn accept(&mut self, index: u64, point: &LasPointRecord);
    fn end_of_batch(&mut self);
}

pub struct NoPreview;

impl PreviewSink for NoPreview {
    fn begin(&mut self, _source: &PreviewSource) {}
    fn accept(&mut self, _index: u64, _point: &LasPointRecord) {}
    fn end_of_batch(&mut self) {}
}

impl<S: PreviewSink> PreviewSink for Option<S> {
    fn begin(&mut self, source: &PreviewSource) {
        if let Some(sink) = self {
            sink.begin(source);
        }
    }
    fn accept(&mut self, index: u64, point: &LasPointRecord) {
        if let Some(sink) = self {
            sink.accept(index, point);
        }
    }
    fn end_of_batch(&mut self) {
        if let Some(sink) = self {
            sink.end_of_batch();
        }
    }
}

pub fn preview_source_of_las_header(header: &las::Header) -> PreviewSource {
    let bounds = header.bounds();
    PreviewSource {
        bounds_min: [bounds.min.x, bounds.min.y, bounds.min.z],
        bounds_max: [bounds.max.x, bounds.max.y, bounds.max.z],
        total_points: header.number_of_points(),
        has_color: header.point_format().has_color,
    }
}
