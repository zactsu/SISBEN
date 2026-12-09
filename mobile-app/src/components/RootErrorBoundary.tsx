import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

interface ErrorBoundaryState {
  error: Error | null;
}

export class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <View style={styles.root}>
          <ScrollView contentContainerStyle={styles.box}>
            <Text style={styles.title}>Smart Watt Meter — Startup Error</Text>
            <Text style={styles.msg}>{this.state.error.message}</Text>
            <Text style={styles.stack}>{this.state.error.stack || ''}</Text>
          </ScrollView>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#090d16', padding: 20, justifyContent: 'center' },
  box: {
    backgroundColor: '#111827',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#ef4444',
  },
  title: { color: '#fca5a5', fontSize: 16, fontWeight: '700', marginBottom: 8 },
  msg: { color: '#f8fafc', fontSize: 14, marginBottom: 10 },
  stack: { color: '#94a3b8', fontSize: 11 },
});
