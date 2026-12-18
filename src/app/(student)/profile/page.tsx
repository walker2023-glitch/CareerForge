import { redirect } from 'next/navigation';
import { exampleStudent } from '../../../data/examples';
import { getOwnProfile } from '../../../lib/data/profile';
import { ProfilePreview } from './ProfilePreview';
import '../../../styles/tokens.css';
import '../../../styles/components.css';
import './profile.css';

export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  if (process.env.CAREERFORGE_E2E_PROFILE_FIXTURE === '1') {
    return <ProfilePreview initialProfile={exampleStudent} fixtureMode />;
  }

  const initialProfile = await getOwnProfile();
  if (!initialProfile) {
    redirect('/sign-in?next=/profile');
  }

  return <ProfilePreview initialProfile={initialProfile} />;
}
