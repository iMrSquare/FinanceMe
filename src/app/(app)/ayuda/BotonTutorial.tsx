'use client';
import { useTutorial } from '@/components/TutorialProvider';
import Button from '@/components/ui/Button';

export default function BotonTutorial() {
  const tutorial = useTutorial();
  return <Button variant="primary" onClick={() => tutorial.open()}>Iniciar el tutorial</Button>;
}
