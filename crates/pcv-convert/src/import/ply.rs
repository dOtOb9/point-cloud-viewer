use std::io::BufRead;

pub use pcv_import::ply::PlyError;
use pcv_import::ply::PlyReader;

use super::point::{PointSource, RawPoint};
use super::ImportError;

pub(crate) struct PlySource<R: BufRead>(PlyReader<R>);

impl<R: BufRead> PlySource<R> {
    pub(crate) fn open(reader: R) -> Result<Self, ImportError> {
        Ok(Self(PlyReader::open(reader)?))
    }
}

impl<R: BufRead> PointSource for PlySource<R> {
    fn has_color(&self) -> bool {
        self.0.has_color()
    }

    fn declared_point_count(&self) -> u64 {
        self.0.declared_point_count()
    }

    fn for_each_point(
        mut self,
        visit: &mut dyn FnMut(RawPoint) -> Result<(), ImportError>,
    ) -> Result<(), ImportError> {
        while let Some(point) = self.0.next_point()? {
            visit(point)?;
        }
        Ok(())
    }
}
