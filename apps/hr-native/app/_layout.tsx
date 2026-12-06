import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AttendancePreviewProvider } from '@/features/AttendancePreviewProvider';
import { DocumentPreviewProvider } from '@/features/DocumentPreviewProvider';
import { TaskPreviewProvider } from '@/features/TaskPreviewProvider';
import { LanguageProvider } from '@/i18n/LanguageProvider';

export default function RootLayout() {
  return (
    <LanguageProvider>
      <AttendancePreviewProvider>
        <TaskPreviewProvider>
          <DocumentPreviewProvider>
            <StatusBar style="dark" />
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="my-day" />
              <Stack.Screen name="profile" />
              <Stack.Screen name="documents" />
            </Stack>
          </DocumentPreviewProvider>
        </TaskPreviewProvider>
      </AttendancePreviewProvider>
    </LanguageProvider>
  );
}
