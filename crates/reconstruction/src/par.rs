// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// Data parallelism for the bundle adjustment, with one code path for both builds.
//
// The threaded build (`--features threads`: wasm atomics + shared memory, a rayon pool
// started from JS by `initThreadPool`, see lib.rs) runs `for_each_index` on the pool;
// the default build runs the same calls in a loop. Callers split their work so the
// result does not depend on how many threads ran it: every output element has exactly
// one writer, and every sum is taken in a fixed order (see bundle.rs, the Schur step).

/// `f(i)` for every i in 0..n, on the thread pool when there is one (in a loop for one
/// item, or while an `Inline` guard is alive on this thread).
#[cfg(feature = "threads")]
pub(crate) fn for_each_index<F: Fn(usize) + Sync + Send>(n: usize, f: F) {
    use rayon::prelude::*;
    if n <= 1 || INLINE.with(|c| c.get()) {
        for i in 0..n { f(i) }
        return;
    }
    (0..n).into_par_iter().for_each(f);
}

#[cfg(feature = "threads")]
thread_local! { static INLINE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }

/// While alive and `on`, every `for_each_index` called on this thread runs as a loop on
/// it, and so do the calls inside those loops: for a problem too small for the pool,
/// whose hand-offs to other threads (and the data they leave in other cores' caches)
/// cost more than they save. The same items in the same order, so the same bits.
pub(crate) struct Inline { #[cfg(feature = "threads")] was: bool }
impl Inline {
    pub(crate) fn new(on: bool) -> Inline {
        #[cfg(feature = "threads")]
        { Inline { was: INLINE.with(|c| c.replace(on || c.get())) } }
        #[cfg(not(feature = "threads"))]
        { let _ = on; Inline {} }
    }
}
impl Drop for Inline {
    fn drop(&mut self) {
        #[cfg(feature = "threads")]
        INLINE.with(|c| c.set(self.was));
    }
}

/// `f(i)` for every i in 0..n, on the thread pool when there is one.
#[cfg(not(feature = "threads"))]
pub(crate) fn for_each_index<F: Fn(usize)>(n: usize, f: F) {
    for i in 0..n { f(i) }
}

/// A raw pointer that may cross threads. Whoever writes through it must make sure no
/// two threads touch the same element (the callers give every element one owner). It
/// keeps the slice's length, so a debug build (the Rust tests) checks every index.
pub(crate) struct SyncPtr<T> { ptr: *mut T, len: usize }
impl<T> Clone for SyncPtr<T> { fn clone(&self) -> Self { *self } }
impl<T> Copy for SyncPtr<T> {}
unsafe impl<T> Send for SyncPtr<T> {}
unsafe impl<T> Sync for SyncPtr<T> {}
impl<T> SyncPtr<T> {
    pub(crate) fn of(v: &mut [T]) -> Self { SyncPtr { ptr: v.as_mut_ptr(), len: v.len() } }
    /// # Safety
    /// `i` is in bounds and no other thread accesses element `i` meanwhile.
    #[inline(always)]
    pub(crate) unsafe fn at<'a>(self, i: usize) -> &'a mut T {
        debug_assert!(i < self.len, "SyncPtr index {i} out of {}", self.len);
        &mut *self.ptr.add(i)
    }
    /// # Safety
    /// `i..i + len` is in bounds and no other thread accesses it meanwhile.
    #[inline(always)]
    pub(crate) unsafe fn slice<'a>(self, i: usize, len: usize) -> &'a mut [T] {
        debug_assert!(i.checked_add(len).is_some_and(|e| e <= self.len), "SyncPtr range {i}+{len} out of {}", self.len);
        std::slice::from_raw_parts_mut(self.ptr.add(i), len)
    }
    /// # Safety
    /// `i..i + len` is in bounds and no thread writes it meanwhile.
    #[inline(always)]
    pub(crate) unsafe fn slice_ref<'a>(self, i: usize, len: usize) -> &'a [T] {
        debug_assert!(i.checked_add(len).is_some_and(|e| e <= self.len), "SyncPtr range {i}+{len} out of {}", self.len);
        std::slice::from_raw_parts(self.ptr.add(i), len)
    }
}

/// Items per task for the per-observation and per-point loops: big enough that the pool's
/// overhead does not show, small enough to balance.
pub(crate) const CHUNK: usize = 4096;

/// [f(0), …, f(n−1)], computed on the pool when there is one. A caller that sums the
/// result in index order gets the bits of a plain loop.
pub(crate) fn map_indexed<T: Clone + Default + Send, F: Fn(usize) -> T + Sync + Send>(n: usize, f: F) -> Vec<T> {
    let mut out = vec![T::default(); n];
    let p = SyncPtr::of(&mut out);
    for_each_index(n.div_ceil(CHUNK), |k| {
        // SAFETY: chunk k alone writes indices k·CHUNK … (k+1)·CHUNK − 1.
        for i in k * CHUNK..((k + 1) * CHUNK).min(n) { unsafe { *p.at(i) = f(i); } }
    });
    out
}
