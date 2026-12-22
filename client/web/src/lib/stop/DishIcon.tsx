import {createEffect, onCleanup} from 'solid-js';
import dish from '~/lib/assets/satellite-dish.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import {finish, pulse} from '~/lib/ui/waves';

export default function DishIcon(props: {searching: boolean; class?: string}) {
  let icon!: SVGSVGElement;

  createEffect(() => {
    if (!props.searching) return;
    // satellite-dish.svg: inner, plate, outer, stick
    const [inner, , outer] = icon.children;
    const runs = pulse([inner], [outer], Infinity);
    onCleanup(() => finish(runs));
  });

  return <Icon svg={dish} size={16} class={props.class} ref={icon} />;
}
