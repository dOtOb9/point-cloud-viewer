use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::Duration;

use pcv_convert::preview::channel::PREVIEW_PUBLISH_INTERVAL;
use pcv_convert::preview::store::parse_generation_key;
use pcv_convert::preview::{
    PreviewChannel, PreviewFeed, PreviewReadError, PreviewUpdate, DESKTOP_PREVIEW_POINT_CAP,
};
use tauri::State;

pub const MAX_ENDED_PREVIEWS_HELD: usize = 1;
const PREVIEW_PATH_PREFIX: &str = "preview/";

static NEXT_CONVERSION_ID: AtomicU64 = AtomicU64::new(1);

pub fn next_conversion_id() -> u64 {
    NEXT_CONVERSION_ID.fetch_add(1, Ordering::Relaxed)
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PreviewNodeDto {
    pub key: String,
    pub position_key: String,
    pub point_count: u32,
    pub bounds_min: [f64; 3],
    pub bounds_max: [f64; 3],
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct PreviewReplacementDto {
    pub old_key: String,
    pub new_key: String,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PreviewEvent {
    pub conversion_id: u64,
    pub total_points: u64,
    pub has_color: bool,
    pub bounds_min: [f64; 3],
    pub bounds_max: [f64; 3],
    pub nodes: Vec<PreviewNodeDto>,
    pub replacements: Vec<PreviewReplacementDto>,
}

pub fn preview_event(conversion_id: u64, update: PreviewUpdate) -> PreviewEvent {
    PreviewEvent {
        conversion_id,
        total_points: update.source.total_points,
        has_color: update.source.has_color,
        bounds_min: update.source.bounds_min,
        bounds_max: update.source.bounds_max,
        nodes: update
            .nodes
            .into_iter()
            .map(|n| PreviewNodeDto {
                key: n.key,
                position_key: n.position_key,
                point_count: n.point_count,
                bounds_min: n.bounds_min,
                bounds_max: n.bounds_max,
            })
            .collect(),
        replacements: update
            .replacements
            .into_iter()
            .map(|r| PreviewReplacementDto {
                old_key: r.old_key,
                new_key: r.new_key,
            })
            .collect(),
    }
}

struct PreviewEntry {
    conversion_id: u64,
    channel: Arc<PreviewChannel>,
    ended: bool,
}

#[derive(Default, Clone)]
pub struct PreviewState(Arc<Mutex<Vec<PreviewEntry>>>);

impl PreviewState {
    fn entries(&self) -> Result<MutexGuard<'_, Vec<PreviewEntry>>, String> {
        self.0
            .lock()
            .map_err(|_| "preview state mutex poisoned".to_string())
    }

    fn register(&self, conversion_id: u64, channel: Arc<PreviewChannel>) -> Result<(), String> {
        let mut entries = self.entries()?;
        let ended_with_points = entries
            .iter()
            .filter(|e| e.ended && e.channel.holds_store())
            .count();
        let mut to_drop = ended_with_points.saturating_sub(MAX_ENDED_PREVIEWS_HELD);
        entries.retain(|entry| {
            if !entry.ended {
                return true;
            }
            if !entry.channel.holds_store() {
                return false;
            }
            if to_drop > 0 {
                to_drop -= 1;
                entry.channel.discard();
                return false;
            }
            true
        });
        entries.push(PreviewEntry {
            conversion_id,
            channel,
            ended: false,
        });
        Ok(())
    }

    fn mark_ended(&self, conversion_id: u64) {
        if let Ok(mut entries) = self.entries() {
            for entry in entries.iter_mut() {
                if entry.conversion_id == conversion_id {
                    entry.ended = true;
                }
            }
        }
    }

    pub fn discard(&self, conversion_id: u64) -> Result<bool, String> {
        let mut entries = self.entries()?;
        let before = entries.len();
        entries.retain(|entry| {
            if entry.conversion_id == conversion_id {
                entry.channel.discard();
                return false;
            }
            true
        });
        Ok(entries.len() != before)
    }

    #[cfg(test)]
    fn held_conversion_ids(&self) -> Vec<u64> {
        self.entries()
            .map(|entries| entries.iter().map(|e| e.conversion_id).collect())
            .unwrap_or_default()
    }

    pub fn read_node(&self, conversion_id: u64, key: &str) -> Result<Vec<u8>, PreviewReadError> {
        let channel = {
            let entries = self.entries().map_err(PreviewReadError::Internal)?;
            entries
                .iter()
                .find(|e| e.conversion_id == conversion_id)
                .map(|e| e.channel.clone())
                .ok_or(PreviewReadError::Gone)?
        };
        channel.read_node(key)
    }
}

pub struct PreviewSession {
    conversion_id: u64,
    channel: Arc<PreviewChannel>,
    state: PreviewState,
    publisher: Option<JoinHandle<()>>,
}

impl PreviewSession {
    pub fn start(
        state: &PreviewState,
        conversion_id: u64,
        cancel: Arc<AtomicBool>,
        emit: impl FnMut(PreviewEvent) + Send + 'static,
    ) -> Result<PreviewSession, String> {
        Self::start_with_interval(state, conversion_id, cancel, PREVIEW_PUBLISH_INTERVAL, emit)
    }

    pub fn start_with_interval(
        state: &PreviewState,
        conversion_id: u64,
        cancel: Arc<AtomicBool>,
        publish_interval: Duration,
        emit: impl FnMut(PreviewEvent) + Send + 'static,
    ) -> Result<PreviewSession, String> {
        let channel = PreviewChannel::new(cancel);
        let publisher = spawn_publisher(channel.clone(), conversion_id, publish_interval, emit)?;
        if let Err(e) = state.register(conversion_id, channel.clone()) {
            channel.close();
            return Err(e);
        }
        Ok(PreviewSession {
            conversion_id,
            channel,
            state: state.clone(),
            publisher: Some(publisher),
        })
    }

    pub fn feed(&self) -> PreviewFeed {
        PreviewFeed::new(self.channel.clone(), DESKTOP_PREVIEW_POINT_CAP)
    }

    pub fn finish(mut self) {
        self.end();
    }

    fn end(&mut self) {
        self.channel.close();
        if let Some(publisher) = self.publisher.take() {
            if publisher.join().is_err() {
                log::error!(
                    "[preview] publisher thread of conversion {} panicked",
                    self.conversion_id
                );
            }
        }
        self.state.mark_ended(self.conversion_id);
    }
}

impl Drop for PreviewSession {
    fn drop(&mut self) {
        if self.publisher.is_some() {
            self.end();
        }
    }
}

fn spawn_publisher(
    channel: Arc<PreviewChannel>,
    conversion_id: u64,
    publish_interval: Duration,
    mut emit: impl FnMut(PreviewEvent) + Send + 'static,
) -> Result<JoinHandle<()>, String> {
    std::thread::Builder::new()
        .name(format!("preview-publisher-{conversion_id}"))
        .spawn(move || {
            channel.run_publisher(publish_interval, |update| {
                emit(preview_event(conversion_id, update));
            });
        })
        .map_err(|e| format!("下見を送るスレッドを起こせなかった: {e}"))
}

#[derive(Debug, PartialEq, Eq)]
pub struct PreviewNodeRequest {
    pub conversion_id: u64,
    pub key: String,
}

pub fn parse_preview_path(path: &str) -> Option<Result<PreviewNodeRequest, String>> {
    let segment = path.strip_prefix('/').unwrap_or(path);
    let decoded = percent_encoding::percent_decode_str(segment).decode_utf8_lossy();
    let rest = decoded.strip_prefix(PREVIEW_PATH_PREFIX)?;
    Some(parse_preview_rest(rest))
}

fn parse_preview_rest(rest: &str) -> Result<PreviewNodeRequest, String> {
    let Some((id, key)) = rest.split_once('/') else {
        return Err(format!(
            "unknown pcv:// preview path (expected /preview/<conversion id>/cell-<x>-<y>@g<generation>): {rest}"
        ));
    };
    let conversion_id = id
        .parse::<u64>()
        .map_err(|_| format!("invalid conversion id in pcv:// preview path: {id}"))?;
    parse_generation_key(key).map_err(|_| format!("unknown pcv:// preview node key: {key}"))?;
    Ok(PreviewNodeRequest {
        conversion_id,
        key: key.to_string(),
    })
}

#[tauri::command]
pub fn discard_preview(conversion_id: u64, state: State<PreviewState>) -> Result<bool, String> {
    state.discard(conversion_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use copc_core::LasPointRecord;
    use pcv_convert::preview::{PreviewSink, PreviewSource};
    use std::sync::mpsc;
    use std::time::Duration;

    const WAIT_LIMIT: Duration = Duration::from_secs(5);
    const LONG_PUBLISH_INTERVAL: Duration = Duration::from_secs(30);
    const FINISH_TIME_LIMIT: Duration = Duration::from_secs(5);

    fn source() -> PreviewSource {
        PreviewSource {
            bounds_min: [0.0, 0.0, 0.0],
            bounds_max: [100.0, 100.0, 1.0],
            total_points: 2_000_000,
            has_color: false,
        }
    }

    fn record(index: u64) -> LasPointRecord {
        LasPointRecord {
            x: (index % 1_000) as f64 * 0.1,
            y: (index / 1_000 % 1_000) as f64 * 0.1,
            z: 0.5,
            intensity: 0,
            return_number: 1,
            number_of_returns: 1,
            classification: 1,
            scan_direction_flag: false,
            edge_of_flight_line: false,
            scan_angle: 0.0,
            user_data: 0,
            point_source_id: 0,
            synthetic: false,
            key_point: false,
            withheld: false,
            overlap: false,
            scan_channel: 0,
            gps_time: 0.0,
            red: 0,
            green: 0,
            blue: 0,
            nir: 0,
            wave_packet_descriptor_index: 0,
            byte_offset_to_waveform_data: 0,
            waveform_packet_size: 0,
            return_point_waveform_location: 0.0,
            extra_bytes: Vec::new(),
        }
    }

    fn not_cancelled() -> Arc<AtomicBool> {
        Arc::new(AtomicBool::new(false))
    }

    fn session_with_points(
        state: &PreviewState,
        conversion_id: u64,
        cancel: Arc<AtomicBool>,
    ) -> (PreviewSession, mpsc::Receiver<PreviewEvent>) {
        session_with_points_sent_every(state, conversion_id, cancel, PREVIEW_PUBLISH_INTERVAL)
    }

    fn session_with_points_sent_every(
        state: &PreviewState,
        conversion_id: u64,
        cancel: Arc<AtomicBool>,
        publish_interval: Duration,
    ) -> (PreviewSession, mpsc::Receiver<PreviewEvent>) {
        let (sender, receiver) = mpsc::channel();
        let session = PreviewSession::start_with_interval(
            state,
            conversion_id,
            cancel,
            publish_interval,
            move |event| {
                let _ = sender.send(event);
            },
        )
        .expect("start");
        let mut feed = session.feed();
        feed.begin(&source());
        for i in 0..200_000 {
            feed.accept(i, &record(i));
        }
        feed.end_of_batch();
        (session, receiver)
    }

    fn first_key(event: &PreviewEvent) -> String {
        event.nodes[0].key.clone()
    }

    #[test]
    fn sends_the_preview_on_the_conversion_id_it_belongs_to() {
        let state = PreviewState::default();
        let (session, events) = session_with_points(&state, 7, not_cancelled());
        let event = events.recv_timeout(WAIT_LIMIT).expect("event");
        session.finish();

        assert_eq!(event.conversion_id, 7);
        assert_eq!(event.total_points, 2_000_000);
        assert!(!event.nodes.is_empty());
        assert!(event
            .nodes
            .iter()
            .all(|n| n.key.starts_with(&n.position_key)));
        assert!(state.read_node(7, &first_key(&event)).is_ok());
        assert_eq!(
            state.read_node(8, &first_key(&event)),
            Err(PreviewReadError::Gone)
        );
    }

    #[test]
    fn keeps_the_preview_readable_after_the_conversion_ends_until_it_is_discarded() {
        let state = PreviewState::default();
        let (session, events) = session_with_points(&state, 1, not_cancelled());
        let event = events.recv_timeout(WAIT_LIMIT).expect("event");
        session.finish();

        assert!(state.read_node(1, &first_key(&event)).is_ok());
        assert_eq!(state.discard(1), Ok(true));
        assert_eq!(
            state.read_node(1, &first_key(&event)),
            Err(PreviewReadError::Gone)
        );
        assert_eq!(state.discard(1), Ok(false));
    }

    #[test]
    fn keeps_a_cancelled_preview_readable_and_sends_nothing_after_the_cancel() {
        let state = PreviewState::default();
        let cancel = not_cancelled();
        let (session, events) = session_with_points(&state, 1, cancel.clone());
        let event = events.recv_timeout(WAIT_LIMIT).expect("event");
        cancel.store(true, Ordering::Relaxed);
        let mut feed = session.feed();
        feed.begin(&source());
        for i in 200_000..400_000 {
            feed.accept(i, &record(i));
        }
        feed.end_of_batch();
        session.finish();

        assert!(events.try_iter().next().is_none());
        assert!(state.read_node(1, &first_key(&event)).is_ok());
    }

    #[test]
    fn a_session_dropped_without_finishing_stops_its_publisher_and_counts_as_ended() {
        let state = PreviewState::default();
        let (session, events) = session_with_points(&state, 1, not_cancelled());
        events.recv_timeout(WAIT_LIMIT).expect("event");
        drop(session);
        let (second, _) = session_with_points(&state, 2, not_cancelled());
        drop(second);
        let (third, _) = session_with_points(&state, 3, not_cancelled());

        assert_eq!(state.held_conversion_ids(), vec![2, 3]);
        drop(third);
    }

    #[test]
    fn a_new_conversion_drops_ended_previews_beyond_the_one_most_recent() {
        let state = PreviewState::default();
        for id in 1..=3 {
            let (session, events) = session_with_points(&state, id, not_cancelled());
            events.recv_timeout(WAIT_LIMIT).expect("event");
            session.finish();
        }
        let (running, _) = session_with_points(&state, 4, not_cancelled());

        assert_eq!(state.held_conversion_ids(), vec![3, 4]);
        drop(running);
    }

    #[test]
    fn finishing_right_after_an_update_sends_the_last_changes_without_waiting_for_the_interval() {
        let state = PreviewState::default();
        let (session, events) =
            session_with_points_sent_every(&state, 1, not_cancelled(), LONG_PUBLISH_INTERVAL);
        events.recv_timeout(WAIT_LIMIT).expect("first event");
        let mut feed = session.feed();
        feed.begin(&source());
        for i in 500_000..700_000 {
            feed.accept(i, &record(i));
        }
        feed.end_of_batch();

        let finishing = std::time::Instant::now();
        session.finish();
        let held = finishing.elapsed();

        assert!(
            held < FINISH_TIME_LIMIT,
            "finishing held the conversion for {held:?}"
        );
        assert!(
            events.try_iter().count() >= 1,
            "the last changes must be sent before finish returns"
        );
    }

    #[test]
    fn a_conversion_without_a_preview_does_not_push_out_the_preview_still_held() {
        let state = PreviewState::default();
        let (large, events) = session_with_points(&state, 1, not_cancelled());
        let event = events.recv_timeout(WAIT_LIMIT).expect("event");
        large.finish();
        for small_id in 2..=3 {
            let small =
                PreviewSession::start(&state, small_id, not_cancelled(), |_| {}).expect("start");
            let mut feed = small.feed();
            feed.begin(&PreviewSource {
                total_points: 1_000,
                ..source()
            });
            feed.end_of_batch();
            small.finish();
        }
        let (running, _) = session_with_points(&state, 4, not_cancelled());

        assert_eq!(state.held_conversion_ids(), vec![1, 4]);
        assert!(state.read_node(1, &first_key(&event)).is_ok());
        drop(running);
    }

    #[test]
    fn parses_a_preview_node_path_plain_and_as_convert_file_src_encodes_it() {
        for path in ["/preview/3/cell-0-15@g2", "/preview%2F3%2Fcell-0-15%40g2"] {
            assert_eq!(
                parse_preview_path(path),
                Some(Ok(PreviewNodeRequest {
                    conversion_id: 3,
                    key: "cell-0-15@g2".to_string(),
                })),
                "{path}"
            );
        }
    }

    #[test]
    fn leaves_copc_node_paths_to_the_copc_parser() {
        for path in ["/0/1-1-1-1", "/0%2F1-1-1-1", "/42%2F3-0-0-0", "/not-a-node"] {
            assert_eq!(parse_preview_path(path), None, "{path}");
        }
    }

    #[test]
    fn rejects_a_malformed_preview_path() {
        for path in [
            "/preview/x/cell-0-0@g1",
            "/preview/3/1-1-1-1",
            "/preview/3/cell-0-0",
            "/preview/3/cell-16-0@g1",
            "/preview/3",
            "/preview/",
        ] {
            assert!(matches!(parse_preview_path(path), Some(Err(_))), "{path}");
        }
    }
}
