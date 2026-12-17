import {createSignal, Show} from 'solid-js';
import type {DayType} from '~/lib/api/types';
import cross from '~/lib/assets/cross.svg?raw';
import notepad from '~/lib/assets/notepad-text.svg?raw';
import {dayToday, scheduleOf} from '~/lib/domain/timetable';
import ScheduleSheet from '~/lib/line/ScheduleSheet';
import Icon from '~/lib/ui/icons/Icon';
import sheet from '~/lib/ui/sheet/Sheet.module.css';
import styles from './FullTimetable.module.css';

export default function FullTimetable(props: {
  line: string;
  provider: string;
  company?: string;
  destination?: string;
  stop: string;
  station?: string;
  times: string[];
}) {
  const [day, setDay] = createSignal<DayType | null>(null);
  let dialog: HTMLDialogElement | undefined;

  function open() {
    setDay(dayToday());
    dialog?.showModal();
  }

  return (
    <>
      <button class={styles.open} onClick={open}>
        <Icon svg={notepad} size={18} />
        Ver planilla completa
      </button>
      <dialog
        ref={dialog}
        class={styles.dialog}
        aria-label={`Planilla del ${props.line}`}
        onClose={() => setDay(null)}
        onClick={(e) => e.target === dialog && dialog.close()}>
        <Show when={day()}>
          {(d) => (
            <>
              <button
                class={`${sheet.nav} ${sheet.close} ${styles.close}`}
                onClick={() => dialog?.close()}
                aria-label='Cerrar'>
                <Icon svg={cross} size={20} />
              </button>
              <div class={styles.body}>
                <ScheduleSheet
                  line={props.line}
                  provider={props.provider}
                  company={props.company}
                  stop={{stop_name: props.stop, station: props.station}}
                  headsign={props.destination}
                  schedule={scheduleOf(props.times, d())}
                  failed={false}
                  onDay={setDay}
                  neutral
                />
              </div>
            </>
          )}
        </Show>
      </dialog>
    </>
  );
}
