import React, { useEffect, useRef, useState } from 'react';
import { Check, Crop, Focus, Shield, Shuffle, Skull, Sparkles, Trash2, Upload, X, ZoomIn } from 'lucide-react';
import {
  AVATAR_PACK_CATEGORIES,
  getAvatarsByCategory,
  getBotAvatarById,
  type AvatarCategory,
} from '../lib/botAvatars';
import {
  isSafeAvatarImageSrc,
  renderCroppedCustomAvatar,
  validateCustomAvatarFileInput,
} from '../lib/customAvatar';
import { FACE_VALIDATION_ERROR_MESSAGE } from '../lib/faceCascade';
import { PlayerAvatar } from './BotAvatar';

interface AvatarPickerProps {
  /** Selected character avatar ID, or empty string when using automatic unused assignment */
  selectedAvatarId: string;
  onSelect: (avatarId: string) => void;
  /** Optional validated custom photo URL (/api/avatars/...) or data URL for human players */
  customAvatarUrl?: string | null;
  /** Enable compact Upload Photo control inside the existing Avatar Picker */
  allowUploadPhoto?: boolean;
  /** Called with a validated, cropped square data URL after the user confirms Save */
  onUploadPhoto?: (dataUrl: string) => void | Promise<void>;
  /** Called when clearing the uploaded custom photo to revert to the built-in avatar */
  onRemovePhoto?: () => void | Promise<void>;
  /** Optional "Auto" option allowing the server/lobby to automatically assign an unused character */
  allowAuto?: boolean;
  /** Character IDs currently taken by other players in the same room (disabled in picker) */
  takenAvatarIds?: ReadonlySet<string>;
  /** Compact layout for inline panels */
  compact?: boolean;
  ariaLabel?: string;
}

const CATEGORY_ICON: Record<AvatarCategory, React.ReactNode> = {
  classic: <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
  superheroes: <Shield className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
  supervillains: <Skull className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
};

interface PendingCropState {
  objectUrl: string;
  zoom: number;
  offsetX: number;
  offsetY: number;
  naturalWidth: number;
  naturalHeight: number;
  suggestedCrop: { zoom: number; offsetX: number; offsetY: number } | null;
  faceCheckStatus: 'verified' | 'deferred';
}

/**
 * Reusable 36-character avatar picker organized into Classic (12), Superheroes (12),
 * and Supervillains (12) packs, with optional inline Upload Photo, square crop/zoom preview,
 * and revert-to-built-in controls for human players.
 */
export const AvatarPicker: React.FC<AvatarPickerProps> = ({
  selectedAvatarId,
  onSelect,
  customAvatarUrl,
  allowUploadPhoto = false,
  onUploadPhoto,
  onRemovePhoto,
  allowAuto = false,
  takenAvatarIds,
  compact = false,
  ariaLabel = 'Choose your character avatar',
}) => {
  const activeProfile = getBotAvatarById(selectedAvatarId);
  const [activeCategory, setActiveCategory] = useState<AvatarCategory>(
    () => activeProfile?.category ?? 'classic'
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [checkingPhoto, setCheckingPhoto] = useState(false);
  const [pendingCrop, setPendingCrop] = useState<PendingCropState | null>(null);
  const [cropPreviewUrl, setCropPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasCustomPhoto = Boolean(allowUploadPhoto && isSafeAvatarImageSrc(customAvatarUrl));

  // Sync visible category tab if selectedAvatarId changes externally to another pack
  useEffect(() => {
    if (activeProfile?.category) {
      setActiveCategory(activeProfile.category);
    }
  }, [activeProfile?.id, activeProfile?.category]);

  // Clean up object URL when pending crop closes or component unmounts
  useEffect(() => {
    return () => {
      if (pendingCrop?.objectUrl) {
        URL.revokeObjectURL(pendingCrop.objectUrl);
      }
    };
  }, [pendingCrop?.objectUrl]);

  // Update live square preview whenever user adjusts zoom or pan
  useEffect(() => {
    if (!pendingCrop) {
      setCropPreviewUrl(null);
      return;
    }
    let cancelled = false;
    void renderCroppedCustomAvatar(pendingCrop.objectUrl, {
      zoom: pendingCrop.zoom,
      offsetX: pendingCrop.offsetX,
      offsetY: pendingCrop.offsetY,
    }).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setCropPreviewUrl(res.dataUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pendingCrop]);

  const visibleProfiles = getAvatarsByCategory(activeCategory);

  const closePendingCrop = () => {
    if (pendingCrop?.objectUrl) {
      URL.revokeObjectURL(pendingCrop.objectUrl);
    }
    setPendingCrop(null);
    setCropPreviewUrl(null);
  };

  const handlePhotoFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset input value so re-selecting the same file still fires onChange.
    event.target.value = '';
    if (!file || !onUploadPhoto) return;

    setUploadError(null);
    const inputError = validateCustomAvatarFileInput(file);
    if (inputError) {
      setUploadError(inputError);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      const nw = img.naturalWidth || img.width;
      const nh = img.naturalHeight || img.height;
      if (nw <= 0 || nh <= 0) {
        URL.revokeObjectURL(objectUrl);
        setUploadError('The selected image appears to be empty or corrupted.');
        return;
      }

      setCheckingPhoto(true);
      try {
        // Lazy-load the local face detector only during photo upload/replacement.
        const { detectSingleFaceInImage } = await import('../lib/faceDetection');
        const check = await detectSingleFaceInImage(img);
        if (!check.ok && !check.unavailable) {
          URL.revokeObjectURL(objectUrl);
          setUploadError(check.error ?? FACE_VALIDATION_ERROR_MESSAGE);
          return;
        }

        if (pendingCrop?.objectUrl) {
          URL.revokeObjectURL(pendingCrop.objectUrl);
        }
        const suggested = check.ok && check.suggestedCrop ? check.suggestedCrop : null;
        setPendingCrop({
          objectUrl,
          zoom: suggested?.zoom ?? 1,
          offsetX: suggested?.offsetX ?? 0,
          offsetY: suggested?.offsetY ?? 0,
          naturalWidth: nw,
          naturalHeight: nh,
          suggestedCrop: suggested,
          faceCheckStatus: check.ok ? 'verified' : 'deferred',
        });
      } catch {
        // Fail safely to server-authoritative check if client module fails to load.
        if (pendingCrop?.objectUrl) {
          URL.revokeObjectURL(pendingCrop.objectUrl);
        }
        setPendingCrop({
          objectUrl,
          zoom: 1,
          offsetX: 0,
          offsetY: 0,
          naturalWidth: nw,
          naturalHeight: nh,
          suggestedCrop: null,
          faceCheckStatus: 'deferred',
        });
      } finally {
        setCheckingPhoto(false);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setUploadError('Could not read that image file. Please choose a valid PNG, JPG, or WebP photo.');
    };
    img.src = objectUrl;
  };

  const handleConfirmCropSave = async () => {
    if (!pendingCrop || !onUploadPhoto) return;
    setUploadError(null);
    setUploadingPhoto(true);
    try {
      const result = await renderCroppedCustomAvatar(pendingCrop.objectUrl, {
        zoom: pendingCrop.zoom,
        offsetX: pendingCrop.offsetX,
        offsetY: pendingCrop.offsetY,
      });
      if (!result.ok) {
        setUploadError(result.error);
        return;
      }

      // Validate the final cropped photo before submitting (guards against panning/zooming face out of frame).
      try {
        const { detectSingleFaceInDataUrl } = await import('../lib/faceDetection');
        const finalCheck = await detectSingleFaceInDataUrl(result.dataUrl);
        if (!finalCheck.ok && !finalCheck.unavailable) {
          setUploadError(finalCheck.error ?? FACE_VALIDATION_ERROR_MESSAGE);
          return;
        }
      } catch {
        // Server still runs authoritative validation before saving.
      }

      await onUploadPhoto(result.dataUrl);
      closePendingCrop();
    } finally {
      setUploadingPhoto(false);
    }
  };

  const canPanX = Boolean(
    pendingCrop &&
      pendingCrop.naturalWidth >
        Math.min(pendingCrop.naturalWidth, pendingCrop.naturalHeight) / pendingCrop.zoom + 1
  );
  const canPanY = Boolean(
    pendingCrop &&
      pendingCrop.naturalHeight >
        Math.min(pendingCrop.naturalWidth, pendingCrop.naturalHeight) / pendingCrop.zoom + 1
  );

  return (
    <div className="space-y-2.5" role="group" aria-label={ariaLabel} data-testid="avatar-picker">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6051] dark:text-[#9AA8BE]">
        <div className="flex items-center gap-2 min-w-0">
          {hasCustomPhoto && (
            <img
              src={customAvatarUrl ?? ''}
              alt="Custom photo preview"
              className="w-7 h-7 rounded-full object-cover object-center ring-2 ring-[#1E6B42] dark:ring-[#FB923C] shrink-0"
            />
          )}
          <span className="font-bold text-[#2D251C] dark:text-[#E6EEF9] leading-snug truncate">
            {hasCustomPhoto
              ? 'Custom photo active'
              : activeProfile
                ? `${activeProfile.name} · ${activeProfile.personality}`
                : 'Auto-assign an unused character on join'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {allowUploadPhoto && onUploadPhoto && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                data-testid="avatar-upload-input"
                aria-label="Upload profile photo"
                onChange={(e) => void handlePhotoFileChange(e)}
              />
              <button
                type="button"
                data-testid="avatar-upload-photo-button"
                disabled={uploadingPhoto || checkingPhoto}
                onClick={() => {
                  setUploadError(null);
                  fileInputRef.current?.click();
                }}
                className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg skeuo-btn-emerald text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-60"
              >
                <Upload className="w-3 h-3 shrink-0" aria-hidden="true" />
                {checkingPhoto ? 'Checking…' : uploadingPhoto ? 'Saving…' : 'Upload Photo'}
              </button>
            </>
          )}
          {hasCustomPhoto && onRemovePhoto && !pendingCrop && (
            <button
              type="button"
              data-testid="avatar-remove-photo-button"
              onClick={() => {
                setUploadError(null);
                void onRemovePhoto();
              }}
              aria-label="Remove uploaded photo"
              title="Revert to built-in avatar"
              className="inline-flex items-center gap-1 min-h-[32px] px-2 py-1 rounded-lg skeuo-btn-silver text-[11px] font-bold text-[#7A271A] dark:text-[#FCA5A5] cursor-pointer shrink-0"
            >
              <Trash2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              Remove
            </button>
          )}
          {allowAuto && selectedAvatarId && !hasCustomPhoto && !pendingCrop && (
            <button
              type="button"
              onClick={() => onSelect('')}
              className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg skeuo-btn-silver text-[11px] font-bold text-[#2D251C] dark:text-[#E6ECF7] cursor-pointer shrink-0"
            >
              <Shuffle className="w-3 h-3" aria-hidden="true" />
              Auto
            </button>
          )}
        </div>
      </div>

      {/* Inline Square Crop, Zoom & Preview Editor inside the existing Avatar Picker */}
      {pendingCrop && (
        <div
          data-testid="avatar-crop-panel"
          className="rounded-2xl skeuo-recessed p-3 space-y-2.5 border border-[#C7B89E] dark:border-[#334155]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#145A38] dark:text-[#86EFAC]">
              <Crop className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Crop Square Photo
            </span>
            <button
              type="button"
              data-testid="avatar-crop-cancel"
              onClick={closePendingCrop}
              disabled={uploadingPhoto}
              className="w-7 h-7 rounded-full skeuo-btn-silver inline-flex items-center justify-center text-[#2D251C] dark:text-[#E6EEF9] cursor-pointer"
              aria-label="Cancel photo crop"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="relative w-28 h-28 rounded-2xl overflow-hidden bg-[#1D232A] ring-2 ring-[#1E6B42] dark:ring-[#FB923C] shrink-0 flex items-center justify-center">
              {cropPreviewUrl ? (
                <img
                  src={cropPreviewUrl}
                  alt="Square crop preview"
                  data-testid="avatar-crop-preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[11px] font-semibold text-white/75">Preview…</span>
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full border border-dashed border-white/60"
              />
            </div>

            <div className="flex-1 w-full space-y-2 text-[11px]">
              <label className="flex items-center gap-2 text-[#4F4336] dark:text-[#CBD5E1] font-semibold">
                <ZoomIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="w-14 shrink-0">Zoom</span>
                <input
                  type="range"
                  data-testid="avatar-crop-zoom"
                  min={1}
                  max={3}
                  step={0.05}
                  value={pendingCrop.zoom}
                  onChange={(e) =>
                    setPendingCrop((prev) =>
                      prev ? { ...prev, zoom: Number(e.target.value) } : null
                    )
                  }
                  className="flex-1 accent-[#1E6B42] dark:accent-[#F97316]"
                />
                <span className="w-9 text-right font-mono tabular-nums">
                  {pendingCrop.zoom.toFixed(1)}×
                </span>
              </label>

              {canPanX && (
                <label className="flex items-center gap-2 text-[#4F4336] dark:text-[#CBD5E1] font-semibold">
                  <span className="w-[74px] shrink-0">Horizontal</span>
                  <input
                    type="range"
                    data-testid="avatar-crop-pan-x"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={pendingCrop.offsetX}
                    onChange={(e) =>
                      setPendingCrop((prev) =>
                        prev ? { ...prev, offsetX: Number(e.target.value) } : null
                      )
                    }
                    className="flex-1 accent-[#1E6B42] dark:accent-[#F97316]"
                  />
                </label>
              )}

              {canPanY && (
                <label className="flex items-center gap-2 text-[#4F4336] dark:text-[#CBD5E1] font-semibold">
                  <span className="w-[74px] shrink-0">Vertical</span>
                  <input
                    type="range"
                    data-testid="avatar-crop-pan-y"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={pendingCrop.offsetY}
                    onChange={(e) =>
                      setPendingCrop((prev) =>
                        prev ? { ...prev, offsetY: Number(e.target.value) } : null
                      )
                    }
                    className="flex-1 accent-[#1E6B42] dark:accent-[#F97316]"
                  />
                </label>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {pendingCrop.suggestedCrop ? (
                  <button
                    type="button"
                    data-testid="avatar-crop-recenter"
                    disabled={uploadingPhoto}
                    onClick={() =>
                      setPendingCrop((prev) =>
                        prev && prev.suggestedCrop
                          ? {
                              ...prev,
                              zoom: prev.suggestedCrop.zoom,
                              offsetX: prev.suggestedCrop.offsetX,
                              offsetY: prev.suggestedCrop.offsetY,
                            }
                          : prev
                      )
                    }
                    className="min-h-[34px] px-2.5 py-1 rounded-lg skeuo-btn-silver text-[11px] font-bold text-[#2D251C] dark:text-[#E6EEF9] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <Focus className="w-3 h-3 shrink-0" aria-hidden="true" />
                    Center Face
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closePendingCrop}
                    disabled={uploadingPhoto}
                    className="min-h-[34px] px-3 py-1 rounded-lg skeuo-btn-silver text-xs font-bold text-[#2D251C] dark:text-[#E6EEF9] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="avatar-crop-save"
                    disabled={uploadingPhoto || !cropPreviewUrl}
                    onClick={() => void handleConfirmCropSave()}
                    className="min-h-[34px] px-3.5 py-1 rounded-lg skeuo-btn-emerald text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {uploadingPhoto ? 'Saving…' : 'Save Photo'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <p className="text-[10px] text-[#6E6051] dark:text-[#94A3B8] leading-snug">
            {pendingCrop.faceCheckStatus === 'verified'
              ? 'Single face detected and auto-centered locally. Resized to a compact square with metadata stripped.'
              : 'Your photo will be checked for a single clear face when saved. Resized to a compact square with metadata stripped.'}
          </p>
        </div>
      )}

      {uploadError && (
        <p
          role="alert"
          data-testid="avatar-upload-error"
          className="text-[11px] font-semibold text-[#B42318] dark:text-[#FCA5A5] leading-snug"
        >
          {uploadError}
        </p>
      )}

      {/* Category Tabs: Classic | Superheroes | Supervillains */}
      <div
        role="tablist"
        aria-label="Avatar categories"
        className="grid grid-cols-3 gap-1.5 rounded-xl skeuo-segment-track p-1"
      >
        {AVATAR_PACK_CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.id;
          const hasSelectedInCategory = !hasCustomPhoto && activeProfile?.category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`avatar-tab-${cat.id}`}
              onClick={() => setActiveCategory(cat.id)}
              className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all inline-flex items-center justify-center gap-1 cursor-pointer ${
                isActive
                  ? 'skeuo-option-selected'
                  : 'text-[#5A4D3F] dark:text-[#A4B2C7] hover:text-[#231D17] dark:hover:text-[#F4F7FC]'
              }`}
            >
              {isActive ? (
                <Check className="w-3.5 h-3.5 stroke-[3] shrink-0" aria-hidden="true" />
              ) : (
                CATEGORY_ICON[cat.id]
              )}
              <span className="truncate">{cat.label}</span>
              {hasSelectedInCategory && !isActive && (
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-[#1E6B42] dark:bg-[#FB923C] shrink-0"
                />
              )}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        aria-label={`${activeCategory} avatars`}
        className={`grid ${
          compact ? 'grid-cols-3 sm:grid-cols-4 gap-1.5' : 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2'
        }`}
      >
        {visibleProfiles.map((profile) => {
          const isSelected = !hasCustomPhoto && selectedAvatarId === profile.id;
          const isTaken = Boolean(takenAvatarIds?.has(profile.id) && !isSelected);

          return (
            <button
              key={profile.id}
              type="button"
              data-avatar-id={profile.id}
              data-taken={isTaken ? 'true' : 'false'}
              disabled={isTaken}
              aria-pressed={isSelected}
              aria-label={
                isTaken
                  ? `${profile.name} (already taken)`
                  : `Select ${profile.name} (${profile.personality})`
              }
              title={
                isTaken
                  ? `${profile.name} — already taken in room`
                  : `${profile.name} — ${profile.personality}`
              }
              onClick={() => {
                setUploadError(null);
                closePendingCrop();
                onSelect(profile.id);
              }}
              className={`relative min-w-0 flex flex-col items-center justify-start gap-1 rounded-2xl p-1.5 sm:p-2 transition-all text-center ${
                isSelected
                  ? 'skeuo-card-selected cursor-pointer'
                  : isTaken
                    ? 'skeuo-recessed opacity-45 cursor-not-allowed'
                    : 'skeuo-card-inset hover:bg-[#FAF5EB] dark:hover:bg-[#1E2534] cursor-pointer'
              }`}
            >
              <PlayerAvatar
                name={profile.name}
                type="human"
                avatarColor={profile.accentColor}
                avatarId={profile.id}
                size="sm"
                animated={false}
              />
              <span
                className={`text-[10px] leading-[1.15] line-clamp-2 w-full ${
                  isSelected
                    ? 'font-extrabold text-[#123320] dark:text-[#FFF7ED]'
                    : 'font-bold text-[#2D251C] dark:text-[#E6EEF9]'
                }`}
              >
                {profile.name}
              </span>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 w-5 h-5 rounded-full skeuo-check-badge flex items-center justify-center"
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
              {isTaken && (
                <span className="absolute inset-x-1 bottom-1 rounded bg-[#231D17]/85 text-[8px] font-bold text-[#FAF5EB] py-0.5 leading-none">
                  Taken
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
