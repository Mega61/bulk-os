import { Box, Column, LinearProgressIndicator, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, openURL, padding } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

import type { Snapshot } from './next';

export type TodayWidgetProps = Snapshot;

// Rendered by expo-widgets in its own runtime: no hooks, no imported values inside, no async.
// Android widgets can't write to the app's DB, so "Log set" deep-links into the session,
// which logs the planned set and starts the rest timer.
const TodayWidget = (props: TodayWidgetProps) => {
  'widget';
  const lime = '#C8F25A';
  const live = props.mode === 'active' || props.mode === 'done';
  const finished = props.mode === 'finished';
  const cta = live || props.mode === 'today';
  // Glance ignores spaceBetween/spacedBy/weight, so: two full-size layers in a Box, one aligned top, one
  // aligned bottom, with fixed Spacers for gaps.
  return (
    <Box modifiers={[fillMaxSize(), background('#121316'), cornerRadius(24), openURL(props.url)]}>
      <Column verticalArrangement="top" modifiers={[fillMaxSize(), padding(18, 16, 18, 16)]}>
        <Text color={live || finished ? lime : '#9EA1AA'} maxLines={1} style={{ fontSize: 11, fontWeight: '800' }}>
          {props.kicker}
        </Text>
        <Spacer modifiers={[height(2)]} />
        <Text color="#F2F3F5" maxLines={1} style={{ fontSize: 22, fontWeight: '800' }}>
          {props.title}
        </Text>
        <Spacer modifiers={[height(2)]} />
        <Text color="#F2F3F5" maxLines={1} style={{ fontSize: 15, fontWeight: live ? '700' : '400' }}>
          {props.line1}
        </Text>
      </Column>
      <Column verticalArrangement="bottom" modifiers={[fillMaxSize(), padding(18, 16, 18, 16), openURL(props.url)]}>
        {props.line2 ? (
          <Text color="#9EA1AA" maxLines={1} style={{ fontSize: 13 }}>
            {props.line2}
          </Text>
        ) : null}
        {props.line2 ? <Spacer modifiers={[height(8)]} /> : null}
        {props.progress >= 0 ? (
          <LinearProgressIndicator progress={props.progress} color={live ? lime : '#F2F3F5'} trackColor="#272B36" modifiers={[fillMaxWidth(), height(6)]} />
        ) : null}
        {props.progress >= 0 && props.action ? <Spacer modifiers={[height(14)]} /> : null}
        {props.action ? (
          <Box contentAlignment="center" modifiers={[fillMaxWidth(), height(48), background(cta ? lime : '#272B36'), cornerRadius(14), openURL(props.actionUrl)]}>
            <Text color={cta ? '#0C0F18' : '#F2F3F5'} style={{ fontSize: 16, fontWeight: '800' }}>
              {props.action}
            </Text>
          </Box>
        ) : null}
      </Column>
    </Box>
  );
};

export default createWidget('Today', TodayWidget, {
  mode: 'rest',
  active: false,
  kicker: 'BULK-OS',
  title: 'Open the app once',
  line1: 'to load today',
  line2: '',
  progress: -1,
  url: 'bulkos://',
  action: '',
  actionUrl: '',
});
