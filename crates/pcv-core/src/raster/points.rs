use std::collections::{BTreeMap, VecDeque};
use std::io::{Read, Seek};

use copc_core::{Entry, VoxelKey};
use copc_reader::CopcReader;

use crate::extract::{ExtractStats, NodeCallback};
use crate::selected_points::{read_selected_points, PointFields, SelectedPoint};

pub struct RasterPoints<'a, R: Read + Seek + Send> {
    reader: CopcReader<R>,
    fields: PointFields,
    pending: VecDeque<VoxelKey>,
    current: VecDeque<SelectedPoint>,
    stats: ExtractStats,
    on_node: Option<NodeCallback<'a>>,
}

impl<'a, R: Read + Seek + Send> RasterPoints<'a, R> {
    pub fn all(reader: CopcReader<R>, fields: PointFields) -> Self {
        Self::of_nodes(reader, fields, |_| true)
    }

    pub fn coarse(reader: CopcReader<R>, fields: PointFields, max_points: u64) -> (Self, i32) {
        let depth = deepest_level_within(&reader, max_points);
        let points = Self::of_nodes(reader, fields, |entry| entry.key.level <= depth);
        (points, depth)
    }

    fn of_nodes(
        reader: CopcReader<R>,
        fields: PointFields,
        selects: impl Fn(&Entry) -> bool,
    ) -> Self {
        let mut stats = ExtractStats::default();
        let mut pending = VecDeque::new();
        for entry in reader.file().hierarchy_entries() {
            if !entry.has_point_data() {
                continue;
            }
            stats.nodes_total += 1;
            if selects(entry) {
                stats.nodes_selected += 1;
                stats.candidate_points += u64::try_from(entry.point_count).unwrap_or(0);
                pending.push_back(entry.key);
            }
        }
        Self {
            reader,
            fields,
            pending,
            current: VecDeque::new(),
            stats,
            on_node: None,
        }
    }

    pub fn stats(&self) -> ExtractStats {
        self.stats
    }

    pub fn set_node_callback(&mut self, callback: NodeCallback<'a>) {
        self.on_node = Some(callback);
    }

    fn load_next_node(&mut self) -> Result<bool, copc_core::Error> {
        let Some(key) = self.pending.pop_front() else {
            return Ok(false);
        };
        self.current = read_selected_points(&mut self.reader, key, self.fields)?.into();
        self.stats.nodes_read += 1;
        self.stats.points_scanned += self.current.len() as u64;
        self.stats.max_buffered_points = self.stats.max_buffered_points.max(self.current.len());
        if let Some(callback) = self.on_node.as_mut() {
            callback(&self.stats)?;
        }
        Ok(true)
    }
}

fn deepest_level_within<R: Read + Seek + Send>(reader: &CopcReader<R>, max_points: u64) -> i32 {
    let mut per_level: BTreeMap<i32, u64> = BTreeMap::new();
    for entry in reader.file().hierarchy_entries() {
        if entry.has_point_data() {
            *per_level.entry(entry.key.level).or_insert(0) +=
                u64::try_from(entry.point_count).unwrap_or(0);
        }
    }
    let mut depth = 0;
    let mut total = 0u64;
    for (&level, &count) in &per_level {
        total += count;
        if level > 0 && total > max_points {
            break;
        }
        depth = level;
    }
    depth
}

impl<R: Read + Seek + Send> Iterator for RasterPoints<'_, R> {
    type Item = copc_core::Result<SelectedPoint>;

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            if let Some(point) = self.current.pop_front() {
                self.stats.points_matched += 1;
                return Some(Ok(point));
            }
            match self.load_next_node() {
                Ok(true) => {}
                Ok(false) => return None,
                Err(e) => {
                    self.pending.clear();
                    self.current.clear();
                    return Some(Err(e));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests;
