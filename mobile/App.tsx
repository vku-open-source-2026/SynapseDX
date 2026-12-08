// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNetworkState } from 'expo-network';
import { StatusBar } from 'expo-status-bar';
import { product } from './src/product';
import { readSnapshot, snapshotStatus, type Snapshot } from './src/public-data';

const key = `${product.name}.public.v1`;
const onWeb = Platform.OS === 'web';

export default function App() {
  return <SafeAreaProvider><StatusBar style="dark" /><PublicApp /></SafeAreaProvider>;
}

function PublicApp() {
  const [page, setPage] = useState<'home' | 'data'>('home');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const network = useNetworkState();
  const offline = network.isConnected === false;
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then((raw) => {
      const cached = readSnapshot(raw);
      if (active && cached) setSnapshot((current) => current ?? cached);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const refresh = useCallback(async () => {
    if (offline || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 12_000);
    setRequesting(true);
    try {
      const response = await fetch(product.url, {
        credentials: 'omit', headers: { Accept: 'application/json' }, signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const next = { ...product.parse(await response.json()), updatedAt: Date.now() };
      if (request.current !== controller) return;
      setSnapshot(next);
      setFailed(false);
      void AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => undefined);
    } catch {
      if (request.current === controller) setFailed(true);
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setRequesting(false);
        setCheckedAt(Date.now());
      }
    }
  }, [offline]);

  useEffect(() => {
    void refresh();
    const interval = setInterval(() => { if (AppState.currentState === 'active' || onWeb) void refresh(); }, 60_000);
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => {
      clearInterval(interval);
      app.remove();
      const current = request.current;
      request.current = null;
      current?.abort();
      setRequesting(false);
    };
  }, [refresh]);

  useEffect(() => {
    if (!onWeb) return;
    const readHash = () => setPage(window.location.hash === `#/${product.route}` ? 'data' : 'home');
    readHash();
    window.addEventListener('hashchange', readHash);
    return () => window.removeEventListener('hashchange', readHash);
  }, []);

  function navigate(next: 'home' | 'data') {
    setPage(next);
    if (onWeb) window.location.hash = next === 'data' ? `/${product.route}` : '/';
  }

  const state = snapshotStatus(snapshot, offline, failed, checkedAt);
  const updated = snapshot ? new Date(snapshot.updatedAt).toLocaleString('vi-VN') : null;
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.container}>
          <View style={styles.brand}>
            <Image accessibilityIgnoresInvertColors source={require('./assets/icon.png')} style={styles.logo} />
            <View style={styles.brandCopy}>
              <Text accessibilityRole="header" style={styles.name}>{product.name}</Text>
              <Text style={styles.subtitle}>{product.description}</Text>
            </View>
          </View>
          <View style={styles.tabs}>
            <Action label="Tổng quan" onPress={() => navigate('home')} active={page === 'home'} />
            <Action label={product.section} onPress={() => navigate('data')} active={page === 'data'} />
          </View>
          {page === 'home' ? (
            <>
              <Text accessibilityRole="header" style={styles.heading}>{product.overview}</Text>
              <Text style={styles.body}>{product.body}</Text>
              <Action label={product.primaryLink.label} onPress={() => void Linking.openURL(product.primaryLink.url)} active />
              {product.links.map((link) => <Action key={link.url} label={link.label} onPress={() => void Linking.openURL(link.url)} />)}
            </>
          ) : (
            <>
              <Text accessibilityRole="header" style={styles.heading}>{product.section}</Text>
              <View style={[styles.status, state.stale && styles.stale]} accessibilityLiveRegion="polite">
                <Text style={styles.rowTitle}>{state.label}</Text>
                {snapshot ? <Text style={styles.body}>{snapshot.summary}</Text> : null}
                {updated ? <Text style={styles.caption}>Cập nhật lần cuối {updated}</Text> : null}
                {failed && checkedAt ? <Text style={styles.caption}>Lần thử gần nhất {new Date(checkedAt).toLocaleString('vi-VN')}</Text> : null}
                {!snapshot && !requesting ? <Text style={styles.caption}>Kết nối mạng để tải dữ liệu công khai.</Text> : null}
                {requesting ? <ActivityIndicator accessibilityLabel="Đang kiểm tra" color={product.accent} /> : null}
                <Action label="Làm mới" onPress={() => void refresh()} disabled={requesting || offline} />
              </View>
              {snapshot?.entries.length === 0 ? <Text style={styles.body}>Chưa có mục công khai.</Text> : null}
              {snapshot?.entries.map((entry) => (
                <View key={entry.id} style={styles.row}>
                  <Text style={styles.rowTitle}>{entry.title}</Text>
                  {entry.detail ? <Text style={styles.body}>{entry.detail}</Text> : null}
                </View>
              ))}
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Action({ label, onPress, active = false, disabled = false }: {
  label: string; onPress: () => void; active?: boolean; disabled?: boolean;
}) {
  return <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
    accessibilityState={{ disabled }} style={[styles.button, active && styles.selected, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, active && styles.selectedText]}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f2f7fb' },
  scroll: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16 },
  container: { width: '100%', maxWidth: 580, gap: 12 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#ffffff', padding: 16, borderRadius: 16 },
  logo: { width: 46, height: 46, borderRadius: 10 },
  brandCopy: { flex: 1, gap: 3 },
  name: { color: '#122439', fontSize: 25, fontWeight: '800' },
  subtitle: { color: '#3d5370', fontSize: 14 },
  tabs: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  button: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#d2dfe9', backgroundColor: '#fff' },
  selected: { backgroundColor: product.accent, borderColor: product.accent },
  disabled: { opacity: 0.55 },
  buttonText: { fontWeight: '700', color: product.accent, fontSize: 15 },
  selectedText: { color: '#fff' },
  heading: { color: '#15273c', fontSize: 23, fontWeight: '800', marginTop: 9 },
  body: { color: '#334b65', fontSize: 15, lineHeight: 21 },
  status: { borderColor: '#bdd9ec', backgroundColor: '#e7f3ff', borderWidth: 1, padding: 14, gap: 8, borderRadius: 12 },
  stale: { backgroundColor: '#fff4e0', borderColor: '#dfc18d' },
  caption: { color: '#3d5370', fontSize: 13 },
  row: { padding: 14, backgroundColor: '#fff', borderColor: '#dde8f0', borderWidth: 1, borderRadius: 10, gap: 5 },
  rowTitle: { fontSize: 16, color: '#17293b', fontWeight: '700' },
});
