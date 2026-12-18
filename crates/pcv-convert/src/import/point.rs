pub(crate) use pcv_import::RawPoint;

pub(crate) trait PointSource {
    fn has_color(&self) -> bool;

    fn declared_point_count(&self) -> u64;

    fn for_each_point(
        self,
        visit: &mut dyn FnMut(RawPoint) -> Result<(), super::ImportError>,
    ) -> Result<(), super::ImportError>;
}
