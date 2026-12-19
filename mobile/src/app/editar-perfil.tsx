import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FotoPerfil } from '@/components/foto-perfil';
import { CATEGORIAS, unirCategorias } from '@/lib/categorias';
import { useConfirmarSalida } from '@/lib/confirmar-salida';
import { intentar, mensajeDeError } from '@/lib/intentar';
import { actualizarMiPerfil, aPerfilDeLaApp } from '@/lib/perfiles';
import { hasForbiddenContact, PROVINCES, useProfileStore } from '@/stores/profile-store';
import { colors } from '@/theme';

const BIO_MAX = 120;
const ABOUT_MAX = 500;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="text-meta font-semibold uppercase text-stone-700">{label}</Text>
      {children}
    </View>
  );
}

export default function EditarPerfilScreen() {
  const profile = useProfileStore((state) => state.profile);
  const updateProfile = useProfileStore((state) => state.updateProfile);
  const setProfile = useProfileStore((state) => state.setProfile);
  const isDemo = useProfileStore((state) => state.isDemo);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [role, setRole] = useState(profile.role);
  const [category, setCategory] = useState(profile.category);
  const [bio, setBio] = useState(profile.bio);
  const [about, setAbout] = useState(profile.about);
  const [place, setPlace] = useState(profile.place);
  const [commissionsOpen, setCommissionsOpen] = useState(profile.commissionsOpen);
  const [priceLow, setPriceLow] = useState(String(profile.priceLow));
  const [priceHigh, setPriceHigh] = useState(String(profile.priceHigh));
  const [openUntil, setOpenUntil] = useState(profile.openUntil);
  const sucio =
    role !== profile.role ||
    category !== profile.category ||
    bio !== profile.bio ||
    about !== profile.about ||
    place !== profile.place ||
    commissionsOpen !== profile.commissionsOpen ||
    priceLow !== String(profile.priceLow) ||
    priceHigh !== String(profile.priceHigh) ||
    openUntil !== profile.openUntil;
  const permitirSalida = useConfirmarSalida(sucio);

  const low = Number(priceLow);
  const high = Number(priceHigh);
  const error = (() => {
    if (profile.isArtist && category === '') return 'Elegí una categoría para aparecer en Explorar.';
    if (profile.isArtist && role.trim() === '') return 'Contá qué tipo de arte hacés.';
    if (hasForbiddenContact(`${bio} ${about}`))
      return 'No se permiten teléfonos ni WhatsApp: el contacto va por la plataforma.';
    // La ficha solo se edita en la demo: con cuenta real no puede trabar el guardado
    if (!isDemo) return null;
    if (!Number.isInteger(low) || !Number.isInteger(high) || low <= 0 || high <= 0)
      return 'Los precios tienen que ser números enteros.';
    if (low > high) return 'El precio mínimo no puede ser mayor que el máximo.';
    if (commissionsOpen && openUntil.trim() === '') return 'Indicá hasta cuándo tomás pedidos.';
    return null;
  })();

  const save = async () => {
    if (error || saving) return;
    const changes = {
      role: role.trim(),
      category,
      bio: bio.trim(),
      about: about.trim(),
      place,
      commissionsOpen,
      priceLow: low,
      priceHigh: high,
      openUntil: openUntil.trim(),
    };
    if (!isDemo) {
      setSaving(true);
      setServerError(null);
      // El backend guarda bio, provincia y categorias; el resto queda en la app por ahora
      const datos = {
        bio: changes.bio,
        provincia: PROVINCES.includes(place) ? place : null,
        ...(profile.isArtist ? { categorias: unirCategorias(changes.category, changes.role) } : {}),
      };
      const resultado = await intentar(() => actualizarMiPerfil(datos));
      if (!resultado.ok) {
        setServerError(mensajeDeError(resultado.error, 'No pudimos guardar. Intentá de nuevo.'));
        setSaving(false);
        return;
      }
      setProfile(aPerfilDeLaApp(resultado.valor, { ...profile, ...changes }));
      permitirSalida();
      router.back();
      return;
    }
    updateProfile(changes);
    permitirSalida();
    router.back();
  };

  const inputClass = 'rounded-xl bg-sand-50 px-4 py-3 text-destacado text-ink';

  return (
    <View className="flex-1 bg-sand-100">
      <SafeAreaView className="flex-1">
        <View className="flex-row items-center justify-between border-b border-sand-300 px-5 py-3">
          <Pressable accessibilityRole="button" onPress={() => router.back()}>
            <Text className="text-destacado text-stone-800">Cancelar</Text>
          </Pressable>
          <Text className="text-destacado font-semibold text-ink">Editar perfil</Text>
          <Pressable
            accessibilityRole="button"
            onPress={save}
            disabled={error !== null || saving}
            className={
              error === null && !saving ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-accent/40 px-4 py-2'
            }>
            <Text className="text-cuerpo font-semibold text-sand-50">{saving ? 'Guardando…' : 'Guardar'}</Text>
          </Pressable>
        </View>

        <KeyboardAvoidingView className="flex-1" behavior="padding">
          <ScrollView
            contentContainerClassName="gap-5 p-5"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <FotoPerfil />

            {profile.isArtist && (
              <Field label="Categoría">
                <View className="flex-row flex-wrap gap-2">
                  {CATEGORIAS.map((item) => (
                    <Pressable
                      key={item}
                      onPress={() => setCategory(item)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: item === category }}
                      className={
                        item === category ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-sand-50 px-4 py-2'
                      }>
                      <Text className={item === category ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo text-ink'}>
                        {item}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </Field>
            )}

            {profile.isArtist && (
              <Field label="Qué hacés">
                <TextInput
                  accessibilityLabel="Qué hacés"
                  value={role}
                  onChangeText={setRole}
                  placeholder="Ilustradora, ceramista, muralista…"
                  placeholderTextColor={colors.stone[700]}
                  maxLength={40}
                  className={inputClass}
                />
              </Field>
            )}

            <Field label={`Bio corta · ${bio.length}/${BIO_MAX}`}>
              <TextInput
                accessibilityLabel="Bio corta"
                value={bio}
                onChangeText={setBio}
                placeholder="Una línea que te presente"
                placeholderTextColor={colors.stone[700]}
                maxLength={BIO_MAX}
                multiline
                className={inputClass}
              />
            </Field>

            {/* "Sobre mí" y la ficha no tienen lugar en la API: con cuenta real
                solo quedaban en la memoria de la app y nadie mas los veia. Los
                precios reales van en Mis servicios */}
            {isDemo && (
            <Field label={`Sobre mí · ${about.length}/${ABOUT_MAX}`}>
              <TextInput
                accessibilityLabel="Sobre mí"
                value={about}
                onChangeText={setAbout}
                placeholder="Tu trayectoria, tu estilo, qué tipo de encargos tomás"
                placeholderTextColor={colors.stone[700]}
                maxLength={ABOUT_MAX}
                multiline
                className={`${inputClass} min-h-24`}
                textAlignVertical="top"
              />
            </Field>
            )}

            <Field label="Provincia">
              <View className="flex-row flex-wrap gap-2">
                {PROVINCES.map((item) => (
                  <Pressable
                    accessibilityRole="button"
                    key={item}
                    onPress={() => setPlace(item)}
                    className={
                      item === place ? 'rounded-full bg-accent px-4 py-2' : 'rounded-full bg-sand-50 px-4 py-2'
                    }>
                    <Text className={item === place ? 'text-cuerpo font-semibold text-sand-50' : 'text-cuerpo text-ink'}>
                      {item}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </Field>

            {profile.isArtist && isDemo && (
              <Field label="Ficha de comisión">
                <View className="gap-4 rounded-2xl bg-sand-50 p-4">
                  <View className="flex-row items-center gap-3">
                    <View className="flex-1">
                      <Text className="text-cuerpo font-semibold text-ink">Abierto a comisiones</Text>
                      <Text className="text-meta text-stone-700">Los clientes pueden solicitarte un encargo</Text>
                    </View>
                    <Switch
                      value={commissionsOpen}
                      onValueChange={setCommissionsOpen}
                      trackColor={{ false: colors.sand[300], true: colors.accent.DEFAULT }}
                      thumbColor={colors.sand[50]}
                    />
                  </View>

                  <View className="flex-row gap-3">
                    <View className="flex-1 gap-1">
                      <Text className="text-meta text-stone-700">Desde (miles de ₡)</Text>
                      <TextInput
                        accessibilityLabel="Precio desde, en miles de colones"
                        value={priceLow}
                        onChangeText={setPriceLow}
                        keyboardType="number-pad"
                        maxLength={4}
                        className="rounded-xl bg-sand-100 px-4 py-3 text-destacado text-ink"
                      />
                    </View>
                    <View className="flex-1 gap-1">
                      <Text className="text-meta text-stone-700">Hasta (miles de ₡)</Text>
                      <TextInput
                        accessibilityLabel="Precio hasta, en miles de colones"
                        value={priceHigh}
                        onChangeText={setPriceHigh}
                        keyboardType="number-pad"
                        maxLength={4}
                        className="rounded-xl bg-sand-100 px-4 py-3 text-destacado text-ink"
                      />
                    </View>
                  </View>

                  {commissionsOpen && (
                    <View className="gap-1">
                      <Text className="text-meta text-stone-700">Tomando pedidos hasta</Text>
                      <TextInput
                        accessibilityLabel="Tomando pedidos hasta"
                        value={openUntil}
                        onChangeText={setOpenUntil}
                        placeholder="noviembre"
                        placeholderTextColor={colors.stone[700]}
                        maxLength={20}
                        className="rounded-xl bg-sand-100 px-4 py-3 text-destacado text-ink"
                      />
                    </View>
                  )}
                </View>
              </Field>
            )}

            {(error ?? serverError) && <Text className="text-cuerpo text-accent-dark">{error ?? serverError}</Text>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
