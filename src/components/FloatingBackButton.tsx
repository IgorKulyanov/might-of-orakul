type Props = {
  onBack: () => void;
  label?: string;
};

/** Плавающая «Назад» внизу экрана (тропа / арена / задания). */
export function FloatingBackButton({
  onBack,
  label = "← Назад",
}: Props) {
  return (
    <>
      <div className="mode-sticky-spacer" aria-hidden />
      <div className="mode-sticky-back">
        <button
          type="button"
          className="mode-sticky-back-btn"
          onClick={onBack}
        >
          {label}
        </button>
      </div>
    </>
  );
}
