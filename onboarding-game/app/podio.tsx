import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  TouchableOpacity,
  Alert,
  ScrollView,
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_BASE_URL } from "./config";

const API_BASE = `${API_BASE_URL}/api`;

type Player = {
  usuarioKey: number;
  nombre: string;
  puntaje: number | null;
  tiempoSegundos: number | null;
};

const NOMBRES_ISLA: Record<number, string> = {
  1: "Introducción AGP",
  2: "HSE",
  3: "Procesos de Producción",
  4: "Conceptos Generales",
  5: "Manipulación del Vidrio",
  6: "Metrología",
  7: "Lectura OF",
  8: "Calidad",
  9: "Evaluación Final",
};

function formatearTiempo(totalSegundos: number | null): string {
  if (totalSegundos == null || !Number.isFinite(totalSegundos)) return "";
  const h = Math.floor(totalSegundos / 3600);
  const m = Math.floor((totalSegundos % 3600) / 60);
  const s = totalSegundos % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export default function PodioScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const islaKey = Number(params.islaKey);

  const [players, setPlayers] = useState<Player[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadPodio();
  }, [islaKey]);

  const loadPodio = async () => {
    try {
      setLoading(true);

      if (!islaKey) {
        Alert.alert("Error", "No se especificó la isla");
        router.back();
        return;
      }

      // 1. Obtener USUARIO_KEY desde AsyncStorage
      const ukStr = await AsyncStorage.getItem("USUARIO_KEY");
      const usuarioKey = Number(ukStr);

      if (!ukStr || !Number.isFinite(usuarioKey) || usuarioKey <= 0) {
        Alert.alert("Sesión inválida", "Vuelve a iniciar sesión.");
        router.replace("/registration");
        return;
      }

      // 2. Obtener USUARIO_NUMERO_ONBOARDING del usuario actual
      const userRes = await fetch(`${API_BASE}/usuarios/${usuarioKey}`);
      const userData = await userRes.json();

      const numeroOnboarding = Number(userData?.data?.USUARIO_NUMERO_ONBOARDING);
      if (!numeroOnboarding || !Number.isFinite(numeroOnboarding)) {
        Alert.alert("Error", "No se pudo obtener el grupo de onboarding.");
        setPlayers([]);
        return;
      }

      // 3. Cargar podio calculado sobre el desempeño completo de la isla
      const podioRes = await fetch(
        `${API_BASE}/niveles/evaluacionFinal/podio-isla?islaKey=${islaKey}&numeroOnboarding=${numeroOnboarding}`
      );
      const podioData = await podioRes.json();

      if (podioData?.success && Array.isArray(podioData?.data)) {
        setPlayers(
          podioData.data.map((row: any) => ({
            usuarioKey: row.usuarioKey,
            nombre: row.nombre ?? "Sin nombre",
            puntaje: row.puntaje != null ? Number(row.puntaje) : null,
            tiempoSegundos:
              row.tiempoSegundos != null ? Number(row.tiempoSegundos) : null,
          }))
        );
      } else {
        setPlayers([]);
      }
    } catch (e: any) {
      console.error("Error cargando podio:", e);
      Alert.alert("Error", "No se pudo cargar el podio");
    } finally {
      setLoading(false);
    }
  };

  // Respondentes arriba ordenados por puntaje (mayor a menor) y desempate por
  // tiempo (menor a mayor); no-respondentes abajo. Replica el mismo criterio
  // que ya aplica el backend, para no depender de que el ordenamiento que
  // llega en la respuesta se preserve.
  const sortedPlayers = [...players].sort((a, b) => {
    if (a.puntaje == null && b.puntaje == null) return 0;
    if (a.puntaje == null) return 1;
    if (b.puntaje == null) return -1;
    if (b.puntaje !== a.puntaje) return b.puntaje - a.puntaje;
    return (a.tiempoSegundos ?? Infinity) - (b.tiempoSegundos ?? Infinity);
  });

  // Top 3 = solo quienes tienen puntaje
  const respondentes = sortedPlayers.filter((p) => p.puntaje != null);
  const top3 = respondentes.slice(0, 3);

  const getMedal = (index: number) => {
    if (index === 0) return "🥇";
    if (index === 1) return "🥈";
    if (index === 2) return "🥉";
    return `#${index + 1}`;
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#FFD700" />
        <Text style={styles.loadingText}>Cargando podio...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>🏆 Podio</Text>
        <Text style={styles.subtitle}>
          Isla: {NOMBRES_ISLA[islaKey] ?? islaKey}
        </Text>
        <Text style={styles.criterio}>
          El puesto se define por el promedio de todos los niveles de la isla. En caso de
          empate, gana quien tardó menos tiempo entre el primer y el último nivel.
        </Text>
      </View>

      {/* TOP 3 — solo respondentes */}
      {top3.length > 0 && (
        <View style={styles.top3Container}>
          {top3[1] && (
            <View style={[styles.medalBox, { marginTop: 20 }]}>
              <Text style={[styles.medalEmoji, { fontSize: 40 }]}>🥈</Text>
              <Text style={styles.medalName} numberOfLines={2}>
                {top3[1].nombre}
              </Text>
              <Text style={styles.medalScore}>{top3[1].puntaje}%</Text>
              <Text style={styles.medalTime}>{formatearTiempo(top3[1].tiempoSegundos)}</Text>
            </View>
          )}

          {top3[0] && (
            <View style={[styles.medalBox, { marginTop: 0 }]}>
              <Text style={[styles.medalEmoji, { fontSize: 50 }]}>🥇</Text>
              <Text
                style={[styles.medalName, { fontSize: 18 }]}
                numberOfLines={2}
              >
                {top3[0].nombre}
              </Text>
              <Text style={[styles.medalScore, { fontSize: 24 }]}>
                {top3[0].puntaje}%
              </Text>
              <Text style={styles.medalTime}>{formatearTiempo(top3[0].tiempoSegundos)}</Text>
            </View>
          )}

          {top3[2] && (
            <View style={[styles.medalBox, { marginTop: 20 }]}>
              <Text style={[styles.medalEmoji, { fontSize: 40 }]}>🥉</Text>
              <Text style={styles.medalName} numberOfLines={2}>
                {top3[2].nombre}
              </Text>
              <Text style={styles.medalScore}>{top3[2].puntaje}%</Text>
              <Text style={styles.medalTime}>{formatearTiempo(top3[2].tiempoSegundos)}</Text>
            </View>
          )}
        </View>
      )}

      {/* LISTA COMPLETA — todos los usuarios, incluso los que no respondieron */}
      <Text style={styles.listTitle}>Todos los participantes</Text>
      <ScrollView style={styles.list}>
        {sortedPlayers.map((p, idx) => (
          <View key={String(p.usuarioKey)} style={styles.playerRow}>
            <Text style={styles.playerRank}>{getMedal(idx)}</Text>
            <Text style={styles.playerName} numberOfLines={1}>
              {p.nombre}
            </Text>
            {p.puntaje != null ? (
              <>
                <Text style={styles.playerTime}>{formatearTiempo(p.tiempoSegundos)}</Text>
                <Text style={styles.playerScore}>{p.puntaje}%</Text>
              </>
            ) : (
              <Text style={styles.playerNoResponse}>Aún no responde</Text>
            )}
          </View>
        ))}
        {sortedPlayers.length === 0 && (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>Aún no hay resultados</Text>
            <Text style={styles.emptySubtext}>
              Sé el primero en completar la evaluación
            </Text>
          </View>
        )}
      </ScrollView>

      <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
        <Text style={styles.backBtnText}>Volver</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F2F4F5",
    padding: 20,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F2F4F5",
  },
  loadingText: {
    color: "#4C4C4C",
    marginTop: 10,
    fontSize: 16,
  },
  header: {
    alignItems: "center",
    marginBottom: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#035E6B",
    textAlign: "center",
  },
  subtitle: {
    fontSize: 20,
    color: "#6B7280",
    marginTop: 5,
  },
  criterio: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 8,
    textAlign: "center",
  },
  top3Container: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "flex-end",
    marginBottom: 20,
  },
  medalBox: {
    alignItems: "center",
    marginHorizontal: 10,
    padding: 15,
    borderRadius: 15,
    backgroundColor: "#FFFFFF",
    width: 160,          // tamaño fijo: no crece con el nombre
    height: 200,
    justifyContent: "center",
  },
  medalEmoji: {
    marginBottom: 5,
  },
  medalName: {
    color: "#4C4C4C",
    fontSize: 14,
    fontWeight: "bold",
    textAlign: "center",
  },
  medalScore: {
    color: "#035E6B",
    fontSize: 18,
    fontWeight: "bold",
    marginTop: 5,
  },
  medalTime: {
    color: "#6B7280",
    fontSize: 12,
    marginTop: 2,
  },
  listTitle: {
    color: "#6B7280",
    fontSize: 13,
    fontWeight: "bold",
    marginBottom: 8,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  list: {
   maxHeight: 250,
  },
  playerRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    marginBottom: 8,
  },
  playerRank: {
    color: "#4C4C4C",
    fontSize: 16,
    fontWeight: "bold",
    width: 44,
  },
  playerName: {
    color: "#4C4C4C",
    fontSize: 16,
    flex: 1,
  },
  playerScore: {
    color: "#035E6B",
    fontSize: 16,
    fontWeight: "bold",
  },
  playerTime: {
    color: "#6B7280",
    fontSize: 13,
    marginRight: 10,
  },
  playerNoResponse: {
    color: "#6B7280",
    fontSize: 13,
    fontStyle: "italic",
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 40,
  },
  emptyText: {
    color: "#4C4C4C",
    fontSize: 18,
    fontWeight: "bold",
  },
  emptySubtext: {
    color: "#6B7280",
    fontSize: 14,
    marginTop: 5,
  },
  backBtn: {
    backgroundColor: "#a3ecf1",
    padding: 15,
    borderRadius: 10,
    alignItems: "center",
    marginTop: 0,
  },
  backBtnText: {
    color: "#1a1a2e",
    fontSize: 16,
    fontWeight: "bold",
  },
});