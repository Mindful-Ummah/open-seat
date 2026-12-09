import React from "react";
import { Platform, StyleSheet, useColorScheme, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Tabs } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { SymbolView } from "expo-symbols";
import { useColors } from "@/hooks/useColors";

function NativeTabLayout() {
  return (
    <NativeTabs>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon
          sf={{ default: "moon", selected: "moon.fill" }}
        />
        <NativeTabs.Trigger.Label>Tonight</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="seats">
        <NativeTabs.Trigger.Icon
          sf={{ default: "fork.knife", selected: "fork.knife" }}
        />
        <NativeTabs.Trigger.Label>Seats</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="give">
        <NativeTabs.Trigger.Icon
          sf={{ default: "heart", selected: "heart.fill" }}
        />
        <NativeTabs.Trigger.Label>Give</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="account">
        <NativeTabs.Trigger.Icon
          sf={{ default: "person", selected: "person.fill" }}
        />
        <NativeTabs.Trigger.Label>Account</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

function ClassicTabLayout() {
  const colors = useColors();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const isIOS = Platform.OS === "ios";
  const isWeb = Platform.OS === "web";

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        headerShown: false,
        tabBarStyle: {
          position: "absolute",
          backgroundColor: isIOS ? "transparent" : colors.background,
          borderTopWidth: isWeb ? 1 : 0,
          borderTopColor: colors.border,
          elevation: 0,
          ...(isWeb ? { height: 84 } : {}),
        },
        tabBarBackground: () =>
          isIOS ? (
            <BlurView
              intensity={100}
              tint={isDark ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
          ) : isWeb ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors.background },
              ]}
            />
          ) : null,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Tonight",
          tabBarIcon: ({ focused }) => {
            const c = focused ? colors.primary : colors.mutedForeground;
            return isIOS ? (
              <SymbolView name="moon" tintColor={c} size={22} />
            ) : (
              <Feather name="moon" size={21} color={c} />
            );
          },
        }}
      />
      <Tabs.Screen
        name="seats"
        options={{
          title: "Seats",
          tabBarIcon: ({ focused }) => {
            const c = focused ? colors.primary : colors.mutedForeground;
            return isIOS ? (
              <SymbolView name="fork.knife" tintColor={c} size={22} />
            ) : (
              <Feather name="map-pin" size={21} color={c} />
            );
          },
        }}
      />
      <Tabs.Screen
        name="give"
        options={{
          title: "Give",
          tabBarIcon: ({ focused }) => {
            const c = focused ? colors.primary : colors.mutedForeground;
            return isIOS ? (
              <SymbolView name="heart" tintColor={c} size={22} />
            ) : (
              <Feather name="heart" size={21} color={c} />
            );
          },
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: "Account",
          tabBarIcon: ({ focused }) => {
            const c = focused ? colors.primary : colors.mutedForeground;
            return isIOS ? (
              <SymbolView name="person" tintColor={c} size={22} />
            ) : (
              <Feather name="user" size={21} color={c} />
            );
          },
        }}
      />
    </Tabs>
  );
}

export default function TabLayout() {
  if (isLiquidGlassAvailable()) {
    return <NativeTabLayout />;
  }
  return <ClassicTabLayout />;
}
