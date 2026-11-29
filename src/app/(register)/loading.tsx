import {Spinner} from '@astryxdesign/core/Spinner';
import {VStack} from '@astryxdesign/core/VStack';

/** Shown while a register page loads its data, so a click in the side nav answers at once (spec §6: every state says what is happening). */
export default function RegisterLoading() {
  return (
    <VStack padding={10} hAlign="center" vAlign="center" minHeight="50vh">
      <Spinner size="lg" label="Loading…" />
    </VStack>
  );
}
