import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, View } from "react-native";

/**
 * DEMO ONLY: the same picture the web app draws (web/src/features/live/test-pattern.ts)
 * in place of camera video until MediaMTX exists. The tile marks it "Demo video".
 * Flat grey bars with a moving teal line that shows the feed is updating.
 * Fixed colours on purpose: it stands in for video, so it does not follow the theme.
 */
const SHADES = ["#e6eaed", "#9aa6b1", "#6b7783", "#2c3843", "#212b35", "#182028"];
const LINE = "#14958f";
/** Same speed as the web: 1px every 20ms. */
const MS_PER_PX = 20;

export function TestPattern() {
  const [width, setWidth] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  // One animated value for the life of the tile.
  const [x] = useState(() => new Animated.Value(-20));

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => active && setReduceMotion(on))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    // DESIGN.md 10.7: respect "Reduce motion": the line stays still.
    if (!width || reduceMotion) return;
    x.setValue(-20);
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: width + 20,
        duration: (width + 40) * MS_PER_PX,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [width, reduceMotion, x]);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row", overflow: "hidden" }}
    >
      {SHADES.map((shade) => (
        <View key={shade} style={{ flex: 1, backgroundColor: shade }} />
      ))}
      <Animated.View
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          width: 6,
          left: reduceMotion ? "40%" : 0,
          backgroundColor: LINE,
          transform: reduceMotion ? [] : [{ translateX: x }],
        }}
      />
    </View>
  );
}
