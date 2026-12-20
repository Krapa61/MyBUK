import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, FileUp, Image, Plus, RefreshCw, X } from 'lucide-react';

interface UploadActionMenuProps {
  label: string;
  onFileSelected: (file: File) => void;
  fileAccept?: string;
  photoAccept?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function UploadActionMenu({
  label,
  onFileSelected,
  fileAccept,
  photoAccept = 'image/*',
  disabled = false,
  className = '',
  ariaLabel,
}: UploadActionMenuProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fallbackCameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  const stopCameraStream = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const closeCamera = () => {
    stopCameraStream();
    setCameraOpen(false);
    setCameraLoading(false);
    setCameraError('');
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const updatePosition = () => {
      const btn = buttonRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuWidth = 220;
      const estimatedHeight = 176;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
      const left = Math.max(
        12,
        Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12)
      );
      const top = openUp ? Math.max(12, rect.top - 8) : Math.min(window.innerHeight - 12, rect.bottom + 8);
      setMenuPos({ top, left, openUp });
    };

    updatePosition();

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMenuOpen(false);
      }
    };

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!cameraOpen) return;

    let cancelled = false;
    setCameraLoading(true);
    setCameraError('');
    stopCameraStream();

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraLoading(false);
          setCameraError('Live camera access is unavailable in this browser. Choose a photo instead.');
        }
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err: any) {
        if (!cancelled) {
          setCameraError(
            err?.name === 'NotAllowedError'
              ? 'Camera permission was blocked. Allow camera access or use Choose Image.'
              : 'Could not open camera on this device. Use Choose Image instead.'
          );
        }
      } finally {
        if (!cancelled) setCameraLoading(false);
      }
    };

    void startCamera();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeCamera();
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      cancelled = true;
      document.removeEventListener('keydown', handleKeyDown, true);
      stopCameraStream();
    };
  }, [cameraOpen, facingMode]);

  const handleInputFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onFileSelected(file);
    }
  };

  const handleCaptureSnapshot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const captured = new File([blob], `camera_${stamp}.jpg`, { type: 'image/jpeg' });
        closeCamera();
        onFileSelected(captured);
      },
      'image/jpeg',
      0.92
    );
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={ariaLabel || label}
        onClick={() => {
          if (disabled) return;
          setMenuOpen((open) => !open);
        }}
        className={
          className ||
          'px-4 py-2 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] text-gray-100 hover:text-[#f5a623] text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition disabled:opacity-50'
        }
      >
        <Plus className="w-4 h-4 text-[#f5a623] shrink-0" />
        {label ? <span>{label}</span> : null}
      </button>

      <input
        ref={photoInputRef}
        type="file"
        accept={photoAccept}
        onChange={handleInputFileChange}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        accept={fileAccept}
        onChange={handleInputFileChange}
        className="hidden"
      />
      <input
        ref={fallbackCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleInputFileChange}
        className="hidden"
      />

      {menuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              transform: menuPos.openUp ? 'translateY(-100%)' : undefined,
            }}
            onClick={(e) => e.stopPropagation()}
            className="z-[70] w-[220px] rounded-xl border border-gray-700 bg-[#202328] py-1.5 shadow-2xl text-xs"
          >
            <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-800">
              Upload Option
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setCameraOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-gray-200 hover:bg-[#2b2f36] hover:text-white transition"
            >
              <Camera className="w-4 h-4 text-[#f5a623] shrink-0" />
              <div>
                <div className="font-medium text-white">Camera</div>
                <div className="text-[10px] text-gray-400">Take a live photo</div>
              </div>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                photoInputRef.current?.click();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-gray-200 hover:bg-[#2b2f36] hover:text-white transition"
            >
              <Image className="w-4 h-4 text-[#f5a623] shrink-0" />
              <div>
                <div className="font-medium text-white">Photo</div>
                <div className="text-[10px] text-gray-400">Select an image</div>
              </div>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                fileInputRef.current?.click();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-gray-200 hover:bg-[#2b2f36] hover:text-white transition"
            >
              <FileUp className="w-4 h-4 text-[#f5a623] shrink-0" />
              <div>
                <div className="font-medium text-white">File Upload</div>
                <div className="text-[10px] text-gray-400">Browse device files</div>
              </div>
            </button>
          </div>,
          document.body
        )}

      {cameraOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-4 backdrop-blur-sm"
            onClick={closeCamera}
          >
            <div
              className="bg-[#2b2f36] border border-gray-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden text-gray-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-700">
                <div className="flex items-center gap-2 text-sm font-semibold text-white font-display">
                  <Camera className="w-4 h-4 text-[#f5a623]" />
                  <span>Capture Document Photo</span>
                </div>
                <button
                  type="button"
                  onClick={closeCamera}
                  aria-label="Close camera"
                  className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 text-xs">
                <div className="relative bg-[#15181c] border border-gray-800 rounded-xl overflow-hidden aspect-[4/3] flex items-center justify-center">
                  {cameraError ? (
                    <div className="p-4 text-center space-y-3">
                      <p className="text-red-300 leading-relaxed">{cameraError}</p>
                      <button
                        type="button"
                        onClick={() => {
                          closeCamera();
                          fallbackCameraInputRef.current?.click();
                        }}
                        className="px-3.5 py-2 bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 font-bold rounded-xl"
                      >
                        Choose Image Instead
                      </button>
                    </div>
                  ) : (
                    <>
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover"
                      />
                      {cameraLoading && (
                        <div className="absolute inset-0 flex items-center justify-center bg-[#15181c]/80 text-gray-300">
                          Starting camera...
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={Boolean(cameraError) || cameraLoading}
                    onClick={() =>
                      setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                    }
                    className="px-3 py-2 bg-[#1c1f24] border border-gray-700 hover:border-gray-500 text-gray-200 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Switch Camera
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={closeCamera}
                      className="px-3.5 py-2 bg-[#1c1f24] border border-gray-700 text-gray-300 rounded-xl hover:bg-gray-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(cameraError) || cameraLoading}
                      onClick={handleCaptureSnapshot}
                      className="px-4 py-2 bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 font-bold rounded-xl inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Camera className="w-3.5 h-3.5" /> Capture Photo
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
