import {onCleanup, onMount} from 'solid-js';
import radio from '~/lib/assets/radio.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import {onBeat, pulse, rise} from '~/lib/ui/waves';

export default function LiveIcon() {
  let icon!: SVGSVGElement;

  onMount(() => {
    // radio.svg: outer, inner, dot, inner, outer
    const [outerLeft, innerLeft, , innerRight, outerRight] = icon.children;
    const inner = [innerLeft, innerRight];
    const outer = [outerLeft, outerRight];
    rise(inner, outer);
    onCleanup(
      onBeat(() => {
        const rising = outerLeft.getAnimations().length > 0;
        if (!rising) pulse(inner, outer);
      })
    );
  });

  return <Icon svg={radio} size={14} ref={icon} />;
}
