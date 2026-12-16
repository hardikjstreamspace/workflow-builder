import * as React from 'react';
import { Sun, Moon, Laptop, Check, Save } from 'lucide-react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/features/auth/hooks/use-auth';
import { toast } from '@/components/ui/toast';

export default function SettingsPage(): React.JSX.Element {
  const { theme, setTheme } = useTheme();
  const { user, updateUser } = useAuth();

  const [name, setName] = React.useState(user?.name || '');
  const [email, setEmail] = React.useState(user?.email || '');
  const [notificationsEnabled, setNotificationsEnabled] = React.useState(true);
  const [autoSaveEnabled, setAutoSaveEnabled] = React.useState(true);

  React.useEffect(() => {
    if (user) {
      setName(user.name);
      setEmail(user.email);
    }
  }, [user]);

  const handleSaveProfile = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Name cannot be empty');
      return;
    }
    updateUser({ name });
    toast.success('Profile details updated successfully');
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-1">
          Configure personal account preferences, system appearance, and workflow options.
        </p>
      </div>

      {/* Appearance */}
      <Card>
        <CardHeader>
          <CardTitle>Appearance & Theme</CardTitle>
          <CardDescription>
            Customize the look and color theme of the Workflow Builder workspace.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`flex flex-col items-center justify-between rounded-xl border-2 p-4 transition-all hover:bg-muted/50 ${
                theme === 'light' ? 'border-primary bg-primary/5' : 'border-border'
              }`}
            >
              <Sun className="h-6 w-6 text-amber-500 mb-2" />
              <span className="text-sm font-semibold">Light</span>
              <span className="text-xs text-muted-foreground mt-1">Standard bright theme</span>
              {theme === 'light' && (
                <div className="mt-2 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs">
                  <Check className="h-3 w-3" />
                </div>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`flex flex-col items-center justify-between rounded-xl border-2 p-4 transition-all hover:bg-muted/50 ${
                theme === 'dark' ? 'border-primary bg-primary/5' : 'border-border'
              }`}
            >
              <Moon className="h-6 w-6 text-blue-400 mb-2" />
              <span className="text-sm font-semibold">Dark</span>
              <span className="text-xs text-muted-foreground mt-1">Dark slate theme</span>
              {theme === 'dark' && (
                <div className="mt-2 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs">
                  <Check className="h-3 w-3" />
                </div>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTheme('system')}
              className={`flex flex-col items-center justify-between rounded-xl border-2 p-4 transition-all hover:bg-muted/50 ${
                theme === 'system' ? 'border-primary bg-primary/5' : 'border-border'
              }`}
            >
              <Laptop className="h-6 w-6 text-muted-foreground mb-2" />
              <span className="text-sm font-semibold">System</span>
              <span className="text-xs text-muted-foreground mt-1">Sync with OS mode</span>
              {theme === 'system' && (
                <div className="mt-2 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs">
                  <Check className="h-3 w-3" />
                </div>
              )}
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Profile Settings */}
      <Card>
        <form onSubmit={handleSaveProfile}>
          <CardHeader>
            <CardTitle>Profile Information</CardTitle>
            <CardDescription>
              Update your display name and view account email identity.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="settings-name">Full Name</Label>
              <Input
                id="settings-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your Name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-email">Email Address</Label>
              <Input
                id="settings-email"
                type="email"
                value={email}
                disabled
                className="bg-muted cursor-not-allowed"
              />
              <p className="text-xs text-muted-foreground">
                Email address is permanently linked to your workspace account.
              </p>
            </div>
          </CardContent>
          <CardFooter className="border-t p-6">
            <Button type="submit" className="gap-2">
              <Save className="h-4 w-4" />
              Save Changes
            </Button>
          </CardFooter>
        </form>
      </Card>

      {/* Workflow Builder Options */}
      <Card>
        <CardHeader>
          <CardTitle>Workflow Engine Preferences</CardTitle>
          <CardDescription>
            Configure editor behavior and execution notifications.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium">Automatic Canvas Autosave</Label>
              <p className="text-xs text-muted-foreground">
                Automatically sync modifications in the workflow canvas after 4 seconds of inactivity.
              </p>
            </div>
            <Switch
              checked={autoSaveEnabled}
              onCheckedChange={setAutoSaveEnabled}
            />
          </div>

          <Separator />

          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-sm font-medium">Execution Notifications</Label>
              <p className="text-xs text-muted-foreground">
                Receive interactive toast alerts whenever a workflow completes or fails.
              </p>
            </div>
            <Switch
              checked={notificationsEnabled}
              onCheckedChange={setNotificationsEnabled}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
