import { Column, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, openURL, padding } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

export type TodayWidgetProps = { title: string; line1: string; line2: string; url: string; active: boolean };

// Rendered by expo-widgets in its own runtime: no hooks, no imports used inside, no async.
const TodayWidget = (props: TodayWidgetProps) => {
  'widget';
  return (
    <Column
      verticalArrangement={{ spacedBy: 4 }}
      modifiers={[fillMaxSize(), background('#121316'), cornerRadius(20), padding(16, 14, 16, 14), openURL(props.url)]}>
      <Text color={props.active ? '#C8F25A' : '#9AA0AB'} style={{ fontSize: 12, fontWeight: '700' }}>
        {props.active ? 'TRAINING NOW' : 'BULK-OS'}
      </Text>
      <Text color="#F2F3F5" style={{ fontSize: 18, fontWeight: '800' }}>
        {props.title}
      </Text>
      <Text color="#F2F3F5" style={{ fontSize: 14 }}>
        {props.line1}
      </Text>
      <Text color={props.active ? '#C8F25A' : '#9AA0AB'} style={{ fontSize: 14, fontWeight: '700' }}>
        {props.line2}
      </Text>
    </Column>
  );
};

export default createWidget('Today', TodayWidget, {
  title: 'bulk-os',
  line1: 'Open the app once to load today',
  line2: '',
  url: 'bulkos://',
  active: false,
});
