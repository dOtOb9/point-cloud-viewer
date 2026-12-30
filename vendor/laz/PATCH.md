# Why this crate is in vendor/

A copy of [`laz` 0.12.2](https://crates.io/crates/laz) (laz-rs, Apache-2.0) with **two changes**: the `seek` fix below and the handling of damaged files (second half of this file).

- Upstream: https://github.com/tmontaigu/laz-rs
- Taken from the crates.io 0.12.2 package; `examples/`, `tests/`, `benches/` and the dev-dependencies
  were removed so that the vendored copy has nothing extra to resolve.

## Change 1: `seek` in variable-size chunks

### What was changed

`src/laszip/sequential/decompression.rs`, `LasZipDecompressor::seek`. After finding the chunk that holds the
wanted point, the old code decoded `point_idx % chunk_point_count` points inside that chunk:

```rust
let delta = point_idx % chunk_table[self.current_chunk].point_count;
```

That is right only when every chunk has the same number of points. COPC files use **variable-size chunks**
(laszip VLR `chunk_size = 0xFFFFFFFF`; one chunk per octree node), so after a seek the decoder was at the
wrong point. The new code uses the real offset inside the chunk:

```rust
let points_before_chunk: u64 = (0..self.current_chunk).map(|i| chunk_table[i].point_count).sum();
let delta = point_idx - points_before_chunk;
```

For fixed-size chunks both give the same value, so nothing changes there.

### Why we need it

The Web conversion/merge splits a file into point ranges and each Worker does `las::Reader::seek(start)`
(`crates/pcv-wasm/src/convert.rs`, `RangeDecompressorCore`). With a COPC input (autzen-classified.copc.laz,
10,653,336 points) the ranges started at the wrong points. Some of them then ran past the end of their chunk
and read the next chunk's bytes as a layer size, and `Vec::resize` with that garbage size panicked with
`capacity overflow` on wasm32 (the same read on a 64-bit machine returns
`IoError: failed to fill whole buffer` instead of panicking). Sequential reads were always right.

The regression test is `range_of_variable_chunk_copc_matches_the_same_slice_of_a_full_read` in
`crates/pcv-wasm/src/convert.rs`.

### When can this be removed

When a laz release computes the offset inside a variable-size chunk correctly. Check that the test above
passes without the `[patch.crates-io]` entry before removing it.

## Change 2: a damaged file is an error, not the end of the process (LZ-1)

The reading side trusted sizes written in the file. A 23 KB COPC file made the process ask for 4,294,967,295
bytes and end with `memory allocation of ... bytes failed`. That is not a panic, so `catch_unwind` cannot stop it.

### What was changed

| Where | Before | After |
|---|---|---|
| `las/utils.rs`, `copy_bytes_into_decoder` | `resize` to the layer size, then read | The buffer grows as bytes arrive (`read_exact_into_growing_vec`). Too few bytes is `UnexpectedEof` |
| same, skipping a layer when the source cannot seek | `vec![0; num_bytes]` | `io::copy` into `io::sink` |
| `laszip/chunk_table.rs`, reading the table from a file | `Vec::with_capacity(number_of_chunks)` | At most 64 Ki entries are reserved. More chunks than the table's position in bytes is `InvalidData` |
| `laszip/parallel/decompression.rs`, `selective` | Reserved the largest point count of the table | Reserves nothing |
| same, compressed bytes in `decompress_many` and `seek` | `resize` to the byte count of the table | Grows as bytes arrive. `seek` now reads until the count or the end; it used to call `read` once and leave zeros behind |
| same, decompressed points that wait for the next call | `resize` to point count times point size | Grows 1 MiB at a time, while decompression succeeds |
| `laszip/vlr.rs`, reading the items | Any item sizes | A sum above 65,535 (the largest LAS point record) is an error |
| `laszip/details.rs`, building a record decompressor | A size written in the VLR for a fixed-size item was used to cut the output, the decompressor used its own | If the declared sizes and the decompressor's record size differ, `InvalidData`. Without this, a file returned points from shifted bytes with no error |
| `las/file.rs`, `SimpleReader::read_to_end` | `resize` to the header's point count times point size | Appends point by point |
| `las/point6.rs`, `las/gps.rs`, GPS time "switch sequence" | Unlimited recursion. Damaged data overflowed the stack and ended the process | More than 4 switches for one point is `InvalidData`. A compressor switches at most once |

Seeking in the last chunk of a file now keeps only the points it could decompress. Before, the buffer was padded
with zeros up to the full chunk size.

### Not changed

- `Vlr::read_from` (`las/file.rs`) and the VLR item list: the length field is 16 bits.
- `laszip/sequential/appender.rs` and the compressors: the writing side.
- A file whose item sizes add up to nearly 65,535 bytes still allocates several hundred MiB of extra byte models.
- A crafted chunk whose data decodes into points for a very long time still produces them, up to the point count
  the file declares. Memory grows with the points actually decoded.

### Test

`crates/pcv-convert/tests/bounded_allocation.rs` counts allocations and refuses any single one above 1 GiB.

### When can this be removed

When an upstream release passes that test without the `[patch.crates-io]` entry.
