import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { offerKind } from '../src/macs';
import { readPairingText, urlFromParams } from '../src/pairing';
import { fingerprintOf, type PairingOffer, toBase64Url } from '../src/relay';
import { useRemote } from '../src/remote';
import { font, radius, size, useColours } from '../src/theme';
import { Body, Button, Card, Stacked, Title } from '../src/ui';

// Pairing: the Mac shows a QR code (Settings › iPhone, or `dispatch-core
// phone pair`), the phone
// reads it, and nothing is trusted until the person taps Pair. A link opened from
// the system camera lands here too, with the same confirm step, so a link
// sent by someone else can never pair this phone on its own.

export default function PairScreen() {
  const { pair, macs } = useRemote();
  const params = useLocalSearchParams();
  const c = useColours();
  const [permission, requestPermission] = useCameraPermissions();
  const [offer, setOffer] = useState<PairingOffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [deviceName, setDeviceName] = useState('iPhone');
  const [busy, setBusy] = useState(false);
  const scanned = useRef(false);

  const read = (text: string) => {
    const parsed = readPairingText(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    setOffer(parsed.offer);
  };

  const fromLink = urlFromParams(params);
  useEffect(() => {
    if (fromLink !== null) read(fromLink);
  }, [fromLink]);

  const confirm = async () => {
    if (offer === null) return;
    setBusy(true);
    setError(null);
    try {
      await pair(
        offer,
        deviceName.trim() === '' ? 'iPhone' : deviceName.trim()
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      scanned.current = false;
    } finally {
      setBusy(false);
    }
  };

  const inputStyle = [
    styles.input,
    { color: c.text, borderColor: c.controlBorder, backgroundColor: c.surface },
  ];

  if (offer !== null) {
    const kind = offerKind(
      { active: null, macs },
      {
        daemonId: offer.daemonId,
        daemonKey: toBase64Url(offer.daemonKey),
        relay: offer.relay,
      }
    );
    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <Card>
          <Title>Pair with {offer.name}?</Title>
          <Body muted>
            Only pair with a Mac you own. This phone will be able to answer
            agents, cancel runs and merge work there.
          </Body>
          <Body mono>{`Key ${fingerprintOf(offer.daemonKey)}`}</Body>
          <Body muted>
            Check your Mac shows the same key under the code. If it does not, do
            not pair.
          </Body>
          {kind === 'key-changed' ? (
            <Card tone="red">
              <Title>This Mac's keys have changed</Title>
              <Body>
                The code says it is a Mac this phone already knows, but with
                different keys. That happens when Dispatch was reset on that
                Mac, or when someone shows a code made to pass as it. Pair only
                if you just reset it yourself; pairing replaces the old keys.
              </Body>
            </Card>
          ) : kind === 'same' ? (
            <Body muted>
              This phone already knows this Mac. Pairing again renews its
              pairing.
            </Body>
          ) : macs.length === 0 ? null : (
            <Body muted>
              It joins the {macs.length === 1 ? 'Mac' : 'Macs'} this phone
              already knows; switch between them in the Mac tab.
            </Body>
          )}
          <Text style={[styles.label, { color: c.text3 }]}>
            Name this phone
          </Text>
          <TextInput
            value={deviceName}
            onChangeText={setDeviceName}
            style={inputStyle}
            maxLength={64}
            autoCorrect={false}
          />
          {error === null ? null : <Body>{error}</Body>}
          <Stacked>
            <Button
              label={busy ? 'Pairing…' : 'Pair'}
              variant="primary"
              size="large"
              disabled={busy}
              onPress={() => void confirm()}
            />
            <Button
              label="Cancel"
              size="large"
              disabled={busy}
              onPress={() => {
                setOffer(null);
                scanned.current = false;
              }}
            />
          </Stacked>
        </Card>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <Card>
        <Title>Scan the code on your Mac</Title>
        <Body muted>
          On your Mac: Dispatch › Settings › iPhone › Show pairing code, or run
          `dispatch-core phone pair`.
        </Body>
        {permission?.granted === true ? (
          <View style={styles.camera}>
            <CameraView
              style={StyleSheet.absoluteFill}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={(result) => {
                if (scanned.current) return;
                scanned.current = true;
                read(result.data);
                if (!readPairingText(result.data).ok)
                  setTimeout(() => (scanned.current = false), 1500);
              }}
            />
          </View>
        ) : (
          <Stacked>
            <Button
              label="Use the camera"
              variant="primary"
              size="large"
              onPress={() => void requestPermission()}
            />
          </Stacked>
        )}
        {permission?.canAskAgain === false && permission.granted !== true ? (
          <Body muted>Camera access is off for Dispatch in Settings.</Body>
        ) : null}
      </Card>
      <Card>
        <Title>Or paste the link</Title>
        <TextInput
          value={pasted}
          onChangeText={setPasted}
          placeholder="dispatch-remote://pair?…"
          placeholderTextColor={c.text4}
          style={inputStyle}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Stacked>
          <Button label="Continue" size="large" onPress={() => read(pasted)} />
        </Stacked>
        {error === null ? null : <Body>{error}</Body>}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: font.medium, fontSize: size.small },
  camera: {
    height: 300,
    borderRadius: radius.group,
    overflow: 'hidden',
    marginTop: 4,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.input,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: font.regular,
    fontSize: size.body,
  },
});
