use std::io::{BufRead, Seek};

pub use pcv_import::pcd::PcdError;
use pcv_import::pcd::PcdReader;

use super::point::{PointSource, RawPoint};
use super::ImportError;

pub(crate) struct PcdSource<R: BufRead>(PcdReader<R>);

impl<R: BufRead + Seek> PcdSource<R> {
    pub(crate) fn open(reader: R) -> Result<Self, ImportError> {
        Ok(Self(PcdReader::open(reader)?))
    }
}

impl<R: BufRead> PointSource for PcdSource<R> {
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
