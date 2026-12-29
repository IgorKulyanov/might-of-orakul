import { TRAILS_WELCOME_ART } from "../game/prologue";
import { MenuAudioDock } from "./MenuAudioDock";

type Props = {
  onDone: () => void;
};

/** Приветствие искателя сразу после вступительного ролика, перед картой троп. */
export function TrailsWelcomeScreen({ onDone }: Props) {
  return (
    <div className="prologue-screen trails-welcome-screen">
      <div className="prologue-top">
        <MenuAudioDock />
      </div>

      <div
        className="prologue-stage has-art trails-welcome-stage"
        style={{ backgroundImage: `url(${TRAILS_WELCOME_ART})` }}
      >
        <div className="prologue-veil trails-welcome-veil" />
        <div className="prologue-copy trails-welcome-copy">
          <h1 className="prologue-title">Приветствую тебя искатель!</h1>
          <p className="prologue-body">
            Перед началом основной игры пройди обучение и стань оракулом той
            стихии, которая тебе кажется ближе и привлекательней.
          </p>
          <p className="prologue-body">
            Пройдя обучение всех пяти стихий, тебе откроется возможность выбрать
            любого оракула, а так же получить дополнительный стартовый бонус!
          </p>
          <p className="prologue-body trails-welcome-luck">УДАЧИ!</p>
          <div className="prologue-actions">
            <button type="button" className="primary large" onClick={onDone}>
              К тропам
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
