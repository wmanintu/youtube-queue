#!/usr/bin/env bash
# One-time setup for automatic deploys, for the owner of the Firebase project. Run it in
# Google Cloud Shell (https://shell.cloud.google.com). Safe to run again.
#
# It lets GitHub Actions deploy without a stored password: Google accepts a deploy only
# from the master branch of this one repository, and the account it uses can publish the
# site and its database rules, nothing else that changes the project.
set -euo pipefail

PROJECT=tidal-horizon-233700
REPO_ID=173853669 # wmanintu/youtube-queue; the number stays the same if it is renamed
POOL=github
PROVIDER=youtube-queue
SA="github-deploy@$PROJECT.iam.gserviceaccount.com"

gc() { gcloud --project "$PROJECT" --quiet "$@"; }
retry() { for i in 1 2 3 4 5 6; do "$@" && return; echo "  not ready yet, trying again…"; sleep 5; done; echo "Failed: $*" >&2; return 1; }

NUMBER="$(gc projects describe "$PROJECT" --format='value(projectNumber)')"
echo "Project $PROJECT ($NUMBER)"

echo "1/4 Turning on the Google services a deploy uses"
gc services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  cloudresourcemanager.googleapis.com serviceusage.googleapis.com firebase.googleapis.com \
  firebasehosting.googleapis.com firebaserules.googleapis.com firestore.googleapis.com firebasedatabase.googleapis.com

echo "2/4 Deploy account"
gc iam service-accounts describe "$SA" >/dev/null 2>&1 ||
  gc iam service-accounts create github-deploy --display-name="GitHub deploys"
for role in firebase.viewer firebasehosting.admin firebaserules.admin datastore.indexAdmin firebasedatabase.admin serviceusage.serviceUsageConsumer; do
  retry gc projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role="roles/$role" --condition=None >/dev/null
done

echo "3/4 Trust GitHub, for this repository's master branch only"
gc iam workload-identity-pools describe "$POOL" --location=global >/dev/null 2>&1 ||
  gc iam workload-identity-pools create "$POOL" --location=global --display-name="GitHub"
gc iam workload-identity-pools providers describe "$PROVIDER" --location=global --workload-identity-pool="$POOL" >/dev/null 2>&1 ||
  retry gc iam workload-identity-pools providers create-oidc "$PROVIDER" --location=global --workload-identity-pool="$POOL" \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
    --attribute-condition="assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/master'"

echo "4/4 Let it use the deploy account"
retry gc iam service-accounts add-iam-policy-binding "$SA" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID" >/dev/null

echo
echo "Done. Last step: save your live .env as the PRODUCTION_ENV secret on GitHub:"
echo "https://github.com/wmanintu/youtube-queue/settings/secrets/actions/new"
