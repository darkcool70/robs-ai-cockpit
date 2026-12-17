//! The clipboard and the program before the quick-chat bar (plan AL.13): copied text and a
//! picture (Windows' snipping tool puts it there) go along with a question; an answer is pasted
//! into the program that was in front before the bar.

use std::sync::atomic::{AtomicIsize, Ordering};

/// The window that was in front when the bar took the focus (0 = none known).
static BEFORE: AtomicIsize = AtomicIsize::new(0);

/// A device-independent bitmap (CF_DIB: header + pixels) as RGBA, top row first. 24 and 32 bit;
/// a 32-bit picture whose alpha is all 0 counts as opaque. (pure)
pub fn dib_to_rgba(dib: &[u8]) -> Option<(Vec<u8>, u32, u32)> {
    let u32_at = |o: usize| dib.get(o..o + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    let head = u32_at(0)? as usize;
    let w = u32_at(4)? as i32;
    let h = u32_at(8)? as i32;
    let bits = u16::from_le_bytes([*dib.get(14)?, *dib.get(15)?]);
    let compression = u32_at(16)?;
    let colours = u32_at(32).unwrap_or(0) as usize;
    if w <= 0 || h == 0 || !(bits == 24 || bits == 32) || !(compression == 0 || compression == 3) {
        return None;
    }
    let (w, top_down, h) = (w as usize, h < 0, h.unsigned_abs() as usize);
    let masks = if compression == 3 && head == 40 { 12 } else { 0 };
    let start = head + masks + colours * 4;
    let px = (bits / 8) as usize;
    let stride = (w * px + 3) & !3;
    if dib.len() < start + stride * h {
        return None;
    }
    let mut out = vec![0u8; w * h * 4];
    let mut any_alpha = false;
    for y in 0..h {
        let src = start + stride * if top_down { y } else { h - 1 - y };
        for x in 0..w {
            let p = src + x * px;
            let o = (y * w + x) * 4;
            out[o] = dib[p + 2];
            out[o + 1] = dib[p + 1];
            out[o + 2] = dib[p];
            out[o + 3] = if px == 4 { dib[p + 3] } else { 255 };
            any_alpha |= px == 4 && dib[p + 3] != 0;
        }
    }
    if px == 4 && !any_alpha {
        for a in out.iter_mut().skip(3).step_by(4) {
            *a = 255;
        }
    }
    Some((out, w as u32, h as u32))
}

#[cfg(windows)]
mod win {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard, SetClipboardData};
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};
    use windows_sys::Win32::System::Ole::{CF_DIB, CF_UNICODETEXT};

    struct Open;
    impl Open {
        fn new() -> Option<Self> {
            for _ in 0..10 {
                if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                    return Some(Open);
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            None
        }
    }
    impl Drop for Open {
        fn drop(&mut self) {
            unsafe { CloseClipboard() };
        }
    }

    pub fn seq() -> u32 {
        unsafe { GetClipboardSequenceNumber() }
    }

    pub fn text() -> Option<String> {
        if unsafe { IsClipboardFormatAvailable(CF_UNICODETEXT as u32) } == 0 {
            return None;
        }
        let _o = Open::new()?;
        unsafe {
            let h = GetClipboardData(CF_UNICODETEXT as u32);
            if h.is_null() {
                return None;
            }
            let p = GlobalLock(h) as *const u16;
            if p.is_null() {
                return None;
            }
            let max = GlobalSize(h) / 2;
            let mut n = 0;
            while n < max && *p.add(n) != 0 {
                n += 1;
            }
            let s = String::from_utf16_lossy(std::slice::from_raw_parts(p, n));
            GlobalUnlock(h);
            Some(s)
        }
    }

    pub fn has_image() -> bool {
        unsafe { IsClipboardFormatAvailable(CF_DIB as u32) != 0 }
    }

    pub fn dib() -> Option<Vec<u8>> {
        if !has_image() {
            return None;
        }
        let _o = Open::new()?;
        unsafe {
            let h = GetClipboardData(CF_DIB as u32);
            if h.is_null() {
                return None;
            }
            let p = GlobalLock(h) as *const u8;
            if p.is_null() {
                return None;
            }
            let v = std::slice::from_raw_parts(p, GlobalSize(h)).to_vec();
            GlobalUnlock(h);
            Some(v)
        }
    }

    pub fn set_text(s: &str) -> bool {
        let wide: Vec<u16> = s.encode_utf16().chain(std::iter::once(0)).collect();
        let Some(_o) = Open::new() else { return false };
        unsafe {
            EmptyClipboard();
            let h = GlobalAlloc(GMEM_MOVEABLE, wide.len() * 2);
            if h.is_null() {
                return false;
            }
            let p = GlobalLock(h) as *mut u16;
            if p.is_null() {
                return false;
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), p, wide.len());
            GlobalUnlock(h);
            // the clipboard owns the memory from here on
            !SetClipboardData(CF_UNICODETEXT as u32, h).is_null()
        }
    }

    pub fn foreground_not_ours() -> isize {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
        unsafe {
            let w = GetForegroundWindow();
            if w.is_null() {
                return 0;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(w, &mut pid);
            if pid == std::process::id() { 0 } else { w as isize }
        }
    }

    /// That window to the front, then Ctrl+V.
    pub fn paste_into(w: isize) -> bool {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL};
        use windows_sys::Win32::UI::WindowsAndMessaging::{IsWindow, SetForegroundWindow};
        let hwnd = w as HWND;
        unsafe {
            if w == 0 || IsWindow(hwnd) == 0 || SetForegroundWindow(hwnd) == 0 {
                return false;
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(150));
        let key = |vk: u16, up: bool| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } },
        };
        let v = b'V' as u16;
        let seq = [key(VK_CONTROL, false), key(v, false), key(v, true), key(VK_CONTROL, true)];
        unsafe { SendInput(seq.len() as u32, seq.as_ptr(), std::mem::size_of::<INPUT>() as i32) == seq.len() as u32 }
    }
}

/// Remember the program in front (called as the bar takes the focus).
pub fn note_before() {
    #[cfg(windows)]
    {
        let w = win::foreground_not_ours();
        if w != 0 {
            BEFORE.store(w, Ordering::SeqCst);
        }
    }
}

#[cfg(windows)]
pub use win::{seq, set_text, text};

#[cfg(windows)]
pub fn has_image() -> bool {
    win::has_image()
}

/// The clipboard's picture as PNG bytes.
#[cfg(windows)]
pub fn image_png() -> Option<Vec<u8>> {
    let (rgba, w, h) = dib_to_rgba(&win::dib()?)?;
    let mut png = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut png, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut wr = enc.write_header().ok()?;
        wr.write_image_data(&rgba).ok()?;
    }
    Some(png)
}

/// Paste `text` into the program that was in front before the bar.
#[cfg(windows)]
pub fn paste_before(text: &str) -> bool {
    set_text(text) && win::paste_into(BEFORE.load(Ordering::SeqCst))
}

#[cfg(not(windows))]
pub fn seq() -> u32 { 0 }
#[cfg(not(windows))]
pub fn text() -> Option<String> { None }
#[cfg(not(windows))]
pub fn has_image() -> bool { false }
#[cfg(not(windows))]
pub fn image_png() -> Option<Vec<u8>> { None }
#[cfg(not(windows))]
pub fn paste_before(_text: &str) -> bool { false }

#[cfg(test)]
mod tests {
    use super::dib_to_rgba;

    fn dib(w: i32, h: i32, bits: u16, px: &[u8]) -> Vec<u8> {
        let mut d = vec![0u8; 40];
        d[0..4].copy_from_slice(&40u32.to_le_bytes());
        d[4..8].copy_from_slice(&w.to_le_bytes());
        d[8..12].copy_from_slice(&h.to_le_bytes());
        d[12..14].copy_from_slice(&1u16.to_le_bytes());
        d[14..16].copy_from_slice(&bits.to_le_bytes());
        d.extend_from_slice(px);
        d
    }

    #[test]
    fn a_bottom_up_24_bit_picture_turns_into_rgba_top_row_first() {
        // 1 x 2, rows padded to 4 bytes: bottom row blue, top row red (BGR order)
        let d = dib(1, 2, 24, &[255, 0, 0, 0, 0, 0, 255, 0]);
        let (rgba, w, h) = dib_to_rgba(&d).unwrap();
        assert_eq!((w, h), (1, 2));
        assert_eq!(rgba, vec![255, 0, 0, 255, 0, 0, 255, 255]);
    }

    #[test]
    fn thirty_two_bit_without_alpha_is_opaque_and_top_down_stays() {
        let d = dib(2, -1, 32, &[0, 255, 0, 0, 10, 20, 30, 0]);
        let (rgba, _, _) = dib_to_rgba(&d).unwrap();
        assert_eq!(rgba, vec![0, 255, 0, 255, 30, 20, 10, 255]);
    }

    #[test]
    fn what_it_cannot_read_is_none() {
        assert!(dib_to_rgba(&[1, 2, 3]).is_none());
        assert!(dib_to_rgba(&dib(1, 1, 8, &[0, 0, 0, 0])).is_none());
        assert!(dib_to_rgba(&dib(4, 4, 24, &[0; 4])).is_none());
    }
}
