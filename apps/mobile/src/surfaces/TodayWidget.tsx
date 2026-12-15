import { Box, Column, LinearProgressIndicator, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, openURL, padding } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';

import type { Snapshot } from './next';

export type TodayWidgetProps = Snapshot;

// Rendered by expo-widgets in its own runtime: no hooks, no imported values inside, no async.
// Android widgets can't write to the app's DB, so "Log set" deep-links into the session,
// which logs the planned set and starts the rest timer.
// Layout: info pinned to the top, bar + button pinned to the bottom, so any widget height looks deliberate.
const TodayWidget = (props: TodayWidgetProps) => {
  'widget';
  const lime = '#C8F25A';
  const live = props.mode === 'active' || props.mode === 'done';
  const finished = props.mode === 'finished';
  return (
    <Column
      verticalArrangement="spaceBetween"
      modifiers={[fillMaxSize(), background('#121316'), cornerRadius(24), padding(18, 16, 18, 16), openURL(props.url)]}>
      <Column verticalArrangement={{ spacedBy: 2 }} modifiers={[fillMaxWidth()]}>
        <Text color={live || finished ? lime : '#9EA1AA'} maxLines={1} style={{ fontSize: 11, fontWeight: '800' }}>
          {props.kicker}
        </Text>
        <Text color="#F2F3F5" maxLines={1} style={{ fontSize: 22, fontWeight: '800' }}>
          {props.title}
        </Text>
        <Text color="#F2F3F5" maxLines={1} style={{ fontSize: 15, fontWeight: live ? '700' : '400' }}>
          {props.line1}
        </Text>
      </Column>
      <Column verticalArrangement={{ spacedBy: 8 }} modifiers={[fillMaxWidth()]}>
        {props.line2 ? (
          <Text color="#9EA1AA" maxLines={1} style={{ fontSize: 13 }}>
            {props.line2}
          </Text>
        ) : null}
        {props.progress >= 0 ? (
          <LinearProgressIndicator progress={props.progress} color={live ? lime : '#F2F3F5'} trackColor="#272B36" modifiers={[fillMaxWidth(), height(6)]} />
        ) : null}
        {props.action ? (
          <Box
            contentAlignment="center"
            modifiers={[fillMaxWidth(), height(48), background(live || props.mode === 'today' ? lime : '#272B36'), cornerRadius(14), openURL(props.actionUrl)]}>
            <Text color={live || props.mode === 'today' ? '#0C0F18' : '#F2F3F5'} style={{ fontSize: 16, fontWeight: '800' }}>
              {props.action}
            </Text>
          </Box>
        ) : null}
      </Column>
    </Column>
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
