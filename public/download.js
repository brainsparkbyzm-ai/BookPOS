    const owner='brainsparkbyzm-ai',repo='BookPOS';
    const apiRoot='https://api.github.com/repos/'+owner+'/'+repo;
    const headers={Accept:'application/vnd.github+json'};

    async function loadWindowsRelease(){
      const response=await fetch(apiRoot+'/releases?per_page=20',{headers});
      if(!response.ok)throw new Error('Release list unavailable');
      const releases=await response.json();
      const release=(releases||[]).find(item=>{
        if(item.draft||item.prerelease)return false;
        const names=(item.assets||[]).map(asset=>asset.name);
        return names.includes('BookPOS-Windows-Setup.exe')&&names.includes('BookPOS-Windows-Portable.exe');
      });
      if(!release)return;
      const assets=release.assets||[];
      const setup=assets.find(x=>x.name==='BookPOS-Windows-Setup.exe'||x.name.startsWith('BookPOS-Windows-Setup-v'));
      const portable=assets.find(x=>x.name==='BookPOS-Windows-Portable.exe'||x.name.startsWith('BookPOS-Windows-Portable-v'));
      if(setup)document.getElementById('windowsSetupDownload').href=setup.browser_download_url;
      if(portable)document.getElementById('windowsPortableDownload').href=portable.browser_download_url;
      if(release.tag_name){
        document.getElementById('releaseVersion').textContent=release.tag_name;
        document.title='BookPOS '+release.tag_name+' — Official Downloads';
      }
      const android=assets.find(x=>x.name==='BookPOS-Android.apk'||x.name.startsWith('BookPOS-Android-v')&&x.name.endsWith('.apk'));
      if(android){
        document.getElementById('androidDownload').href=android.browser_download_url;
        document.getElementById('androidDownload').textContent='Download signed Android APK';
        document.getElementById('androidDownload').dataset.signed='true';
        document.getElementById('androidNote').textContent='This APK is attached to the public release by the signed-release workflow.';
        document.getElementById('signingNotice').hidden=true;
      }
    }

    async function loadAndroidPreview(){
      const response=await fetch(apiRoot+'/actions/workflows/package-apps.yml/runs?branch=main&per_page=12',{headers});
      if(!response.ok)throw new Error('Android workflow list unavailable');
      const data=await response.json();
      const runs=(data.workflow_runs||[]).filter(run=>run.status==='completed'&&run.conclusion==='success');
      for(const run of runs.slice(0,10)){
        const artifactsResponse=await fetch(run.artifacts_url,{headers});
        if(!artifactsResponse.ok)continue;
        const artifacts=await artifactsResponse.json();
        const artifact=(artifacts.artifacts||[]).find(item=>item.name==='BookPOS-Android-Preview-APK'&&!item.expired);
        if(!artifact)continue;
        const link=document.getElementById('androidDownload');
        link.href='https://github.com/'+owner+'/'+repo+'/actions/runs/'+run.id+'/artifacts/'+artifact.id;
        link.textContent='Download Android Preview ZIP';
        document.getElementById('androidNote').textContent='Debug-signed preview only; extract the ZIP to access the APK. It is not update-stable or suitable for Play Store publishing. Artifact expires '+new Date(artifact.expires_at).toLocaleDateString()+'.';
        return;
      }
    }

    (async()=>{
      await loadWindowsRelease().catch(()=>{});
      if(document.getElementById('androidDownload').dataset.signed!=='true'){
        await loadAndroidPreview().catch(()=>{});
      }
    })();
