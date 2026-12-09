"use client";

import { familyService, sundayServices } from "../lib/public-service-schedule";
import { useActionConfirmation } from "./ui/ActionConfirmation";
import { useFeedback } from "./ui/FeedbackProvider";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AppShell, UIIcon } from "./AppShell";
import type { GlyphName } from "./ui/UIIcon";
import { SiteMediaLibrary } from "./SiteMediaLibrary";
import { PortalMissionText } from "./PortalMissionText";
import { PageHeader } from "./ui/PageHeader";
import { ViviEditorialAssistant } from "./ViviEditorialAssistant";
import { ApiRequestError, apiLogin, clearToken, getApiBaseUrl, isInvalidSession, loadStoredToken, storeToken } from "../lib/api";
import type { RiachinhoParsedSuggestion } from "../lib/riachinho-suggestion";
import { defaultSiteLayout, parseSiteLayout, resolveSitePhoto, sectionNames, validSiteImage, type SiteLayout } from "../lib/site-layout";
import { SITE_IDENTITY_PHOTO } from "@idbrf/shared";
import { SURFACE_LOAD_TIMEOUT_MS, surfaceLoadPhase } from "../lib/surface-load";
import { withBasePath } from "../lib/paths";
import { officialLogoAsset } from "../lib/brand";
import ui from "./ui/ui.module.css";
import s from "./site-manager.module.css";

type Tab = "conteudo"|"imagens"|"aparencia"|"estrutura"|"historico"|"vivi";
type Revision = {id:string;date:string;actorUserId:string|null;note:string|null};
type State = {draft:SiteLayout;published:SiteLayout|null;draftUpdatedAt:string|null;publishedAt:string|null;revisions:Revision[];permissions:{canPublish:boolean}};
const tabs: {key:Tab;label:string;icon:GlyphName}[] = [
  {key:"imagens",label:"Fotos",icon:"camera"},
  {key:"conteudo",label:"Textos",icon:"book"},
  {key:"aparencia",label:"Cores",icon:"spark"},
  {key:"estrutura",label:"Seções",icon:"layers"},
  {key:"historico",label:"Histórico",icon:"clock"},
];
const optionalSections = ["galeria", "videos"] as const;
const imageUrl=resolveSitePhoto;

export type EditorialPending = "idle" | "save" | "publish" | "reload";

export function editorialActionLabel(busy: boolean, pending: EditorialPending, kind: Exclude<EditorialPending, "idle">): string {
  if (busy && pending === kind) {
    if (kind === "save") return "Salvando rascunho…";
    if (kind === "publish") return "Publicando…";
    return "Recarregando…";
  }
  if (kind === "save") return "Salvar rascunho";
  if (kind === "publish") return "Publicar página";
  return "Recarregar";
}

export function EditorialFlow({ dirty, saved, canPublish }: { dirty: boolean; saved: boolean; canPublish: boolean }) {
  const current = dirty || !saved ? "editar" : "rascunho";
  return <ol className={s.editorialFlow} aria-label="Etapas do fluxo editorial">
    <li aria-current={current === "editar" ? "step" : undefined}><span>1</span> Editar</li>
    <li aria-current={current === "rascunho" ? "step" : undefined}><span>2</span> Rascunho salvo</li>
    <li><span>3</span> Conferir prévia</li>
    <li data-publish={canPublish ? "allowed" : "restricted"}><span>4</span> {canPublish ? "Publicar" : "Publicação restrita"}</li>
  </ol>;
}

function SiteLayoutCanvas({layout,device}:{layout:SiteLayout;device:"desktop"|"mobile"}){
  return <div className={s.previewCanvas} data-device={device} data-appearance={layout.appearance}>
    <div className={s.previewTop}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={withBasePath(officialLogoAsset)} alt="" width={26} height={26} /><strong>Igreja de Deus</strong><small>Riacho Fundo I</small>
    </div>
    <div className={s.previewCover}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imageUrl(layout.hero.imageUrl)} alt="Fotografia escolhida para a capa" />
      <div className={s.previewIntro}>
        <h2><PortalMissionText text={layout.hero.description} /></h2>
      </div>
    </div>
    <div className={s.previewVisit} aria-label="Horários e endereço">
      <div><small>Quinta-feira</small><strong>{familyService.name} · {familyService.label}</strong></div>
      <div><small>Domingo</small><strong>{sundayServices.map(service => service.label).join(" e ")}</strong></div>
      <div><small>Visite-nos</small><strong>QS 12 · Riacho Fundo I</strong></div>
      <div><small>Comunidade</small><strong>Grupos de Amizade</strong></div>
    </div>
    <div className={s.previewGallery} data-section="identity">
      <h3>Quem somos</h3>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imageUrl((layout.identity ?? SITE_IDENTITY_PHOTO).imageUrl)} alt={(layout.identity ?? SITE_IDENTITY_PHOTO).alt} width={120} />
    </div>
    <div className={s.previewAgenda}><h3>Cultos da semana</h3><p>{familyService.name} · quintas às {familyService.label}</p><p>Domingos às {sundayServices.map(service => service.label).join(" e ")}</p></div>
    <div className={s.previewGroups}><div><small>COMUNIDADE</small><h3>Grupos de Amizade</h3><p>Os grupos disponíveis e o mapa são carregados do cadastro na página pública.</p></div><a href={withBasePath("/#grupos-de-amizade")} target="_blank" rel="noopener noreferrer">Consultar no portal <UIIcon name="arrow" size={14}/></a></div>
    {!layout.hidden.includes("galeria") && <div className={s.previewGallery}>
      <h3>{layout.gallery.title} <em>{layout.gallery.accent}</em></h3><p>{layout.gallery.description}</p>
      <div>{layout.gallery.items.map((item,index)=><figure key={index}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl(item.imageUrl)} alt={item.alt}/><figcaption>{item.title}</figcaption>
      </figure>)}</div>
    </div>}
    {!layout.hidden.includes("videos") && <div className={s.previewGallery} data-section="videos"><h3>Cultos e mensagens</h3></div>}
  </div>;
}

export function SiteReaderPreview({published,device}:{published:SiteLayout|null;device:"desktop"|"mobile"}){
  if(!published){
    return <p className={s.readerEmpty} data-reader="empty">A página pública ainda usa o conteúdo padrão da igreja.</p>;
  }
  return <div data-reader="published"><SiteLayoutCanvas layout={published} device={device}/></div>;
}

async function siteRequest<T>(token:string,path:string,method:"GET"|"PATCH"|"POST"="GET",body?:unknown):Promise<T>{
  if(!/^\/cms\/site-layout(?:\/draft|\/publish|\/restore\/[a-zA-Z0-9-]+)?$/.test(path))throw new Error("Rota não autorizada");
  const r=await fetch(getApiBaseUrl()+path,{
    method,credentials:"omit",cache:"no-store",mode:"cors",
    headers:{Authorization:"Bearer "+token,Accept:"application/json",...(body===undefined?{}:{"Content-Type":"application/json"})},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  if(!r.ok){
    if(r.status===401)throw new ApiRequestError("Sessão expirada. Entre novamente.", 401, "unauthorized");
    if(r.status===403)throw new Error("Seu perfil não tem autorização para gerenciar o site.");
    if(r.status===409)throw new Error("Outra pessoa alterou esta página. Atualize antes de salvar.");
    throw new Error("Não foi possível concluir a operação ("+r.status+").");
  }
  return r.json() as Promise<T>;
}

export function SiteManager() {
  const { showFeedback } = useFeedback();
  const { confirm, confirmation } = useActionConfirmation();
  const [token,setToken]=useState<string|null>(null);
  const [checking,setChecking]=useState(true),[busy,setBusy]=useState(false);
  const [email,setEmail]=useState(""),[password,setPassword]=useState("");
  const [tab,setTab]=useState<Tab>("imagens"),[previewDevice,setPreviewDevice]=useState<"desktop"|"mobile">("desktop"),[previewMode,setPreviewMode]=useState<"rascunho"|"leitor">("rascunho");
  const [layout,setLayout]=useState<SiteLayout>(defaultSiteLayout);
  const [draftUpdatedAt,setDraftUpdatedAt]=useState<string|null>(null);
  const [published,setPublished]=useState<SiteLayout|null>(null);
  const [canPublish,setCanPublish]=useState(false);
  const [publishedAt,setPublishedAt]=useState<string|null>(null);
  const [revisions,setRevisions]=useState<Revision[]>([]);
  const [dirty,setDirty]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
  const [pending,setPending]=useState<EditorialPending>("idle");
  const [imageSlot,setImageSlot]=useState<"hero"|"identity"|number>("hero");

  const configured=Boolean(process.env.NEXT_PUBLIC_API_URL);
  const refresh=useCallback(async(t:string)=>{
    const result=await siteRequest<State>(t,"/cms/site-layout");
    const config=parseSiteLayout(result.draft);
    if(!config)throw new Error("A configuração recebida não é válida.");
    setLayout(config);
    setDraftUpdatedAt(result.draftUpdatedAt);
    setPublished(result.published?parseSiteLayout(result.published):null);
    setPublishedAt(result.publishedAt);
    setRevisions(result.revisions);
    setCanPublish(result.permissions?.canPublish===true);
    setDirty(false);
  },[]);
  useEffect(()=>{
    const saved=loadStoredToken();
    if(!saved){setChecking(false);return;}
    let cancelled=false;
    let settled=false;
    const started=Date.now();
    const timer=window.setTimeout(()=>{
      if(cancelled||settled)return;
      if(surfaceLoadPhase({hasToken:true,elapsedMs:Date.now()-started,settled:false})==="unavailable"){
        setChecking(false);
        setError(current=>current||"A verificação de acesso demorou demais. Atualize a página ou entre novamente.");
      }
    },SURFACE_LOAD_TIMEOUT_MS);
    void refresh(saved).then(()=>{settled=true;if(!cancelled)setToken(saved);})
      .catch(err=>{
        settled=true;
        if(cancelled)return;
        setError(err instanceof Error?err.message:"Falha no acesso.");
        const denied=err instanceof Error && err.message.includes("não tem autorização");
        if(isInvalidSession(err))clearToken();
        else if(!denied)setToken(saved);
      })
      .finally(()=>{if(!cancelled)setChecking(false);});
    return()=>{cancelled=true;window.clearTimeout(timer);};
  },[refresh]);

  function update(next:SiteLayout){setLayout(next);setDirty(true);setNotice("");setPreviewMode("rascunho");}
  function setHero(field:keyof SiteLayout["hero"],value:string){
    update({...layout,hero:{...layout.hero,[field]:value}});
  }
  function setGallery(field:"title"|"accent"|"description",value:string){
    update({...layout,gallery:{...layout.gallery,[field]:value}});
  }
  function setPhoto(value:string){
    if(!validSiteImage(value)){showFeedback({ tone: "error", title: "Foto não selecionada", message: "Escolha uma foto aprovada da biblioteca ou uma imagem enviada ao armazenamento da igreja." });return;}
    setLayout(current => {
      if (imageSlot === "hero") return {...current,hero:{...current.hero,imageUrl:value}};
      if (imageSlot === "identity") return {...current,identity:{...(current.identity??SITE_IDENTITY_PHOTO),imageUrl:value}};
      const items = current.gallery.items.map((item, i) => i === imageSlot ? {...item,imageUrl:value} : item);
      return {...current,gallery:{...current.gallery,items}};
    });
    setDirty(true);
    setNotice("");
    setPreviewMode("rascunho");
    setError("");
  }
  function changePhotoText(index:number,field:"title"|"subtitle"|"alt",value:string){
    update({...layout,gallery:{...layout.gallery,
      items:layout.gallery.items.map((item,i)=>i===index?{...item,[field]:value}:item),
    }});
  }
  function toggle(key:(typeof optionalSections)[number]){
    const hidden=layout.hidden.includes(key)?layout.hidden.filter(x=>x!==key):[...layout.hidden,key];
    update({...layout,hidden});
  }
  async function reloadDraft() {
    if (dirty && !await confirm({
      title: "Recarregar o rascunho?",
      description: "Você perderá as alterações que ainda não salvou.",
      action: "Recarregar rascunho",
    })) return;
    if (!token) return;
    void work(async()=>{await refresh(token);showFeedback({ tone: "info", title: "Rascunho recarregado", message: "A última versão salva foi carregada." });},"reload");
  }
  async function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError("");
    try{
      const response=await apiLogin(email.trim(),password);
      await refresh(response.accessToken);
      storeToken(response.accessToken);setToken(response.accessToken);setPassword("");
    }catch(err){setError(err instanceof Error?err.message:"Erro de login.");}
    finally{setBusy(false);setChecking(false);}
  }
  async function work(fn:()=>Promise<void>, action: EditorialPending = "idle"){
    setBusy(true);setPending(action);setError("");setNotice("");
    try{await fn();}catch(err){showFeedback({ tone: "error", title: "Operação não concluída", message: err instanceof Error?err.message:"Não foi possível concluir. Tente novamente." });}
    finally{setBusy(false);setPending("idle");}
  }
  function save(){
    if(!token)return;
    const validated=parseSiteLayout(layout);
    if(!validated){showFeedback({ tone: "error", title: "Confira a página", message: "Revise os campos obrigatórios, imagens e limites antes de salvar." });return;}
    void work(async()=>{
      const result=await siteRequest<{draftUpdatedAt:string}>(token,"/cms/site-layout/draft","PATCH",{layout:validated,expectedUpdatedAt:draftUpdatedAt});
      setDraftUpdatedAt(result.draftUpdatedAt);setDirty(false);
      showFeedback({ tone: "success", title: "Rascunho salvo", message: "Você pode conferir a prévia antes de publicar." });
    }, "save");
  }
  async function publish(){
    if(!token||dirty||!draftUpdatedAt||!canPublish||busy)return;
    if (!(await confirm({
      title: "Publicar página inicial?",
      description: "O rascunho salvo passará a ser a versão publicada da página inicial.",
      action: "Publicar página",
      cancel: "Voltar ao rascunho",
    }))) return;
    void work(async()=>{
      await siteRequest(token,"/cms/site-layout/publish","POST",{expectedUpdatedAt:draftUpdatedAt});
      await refresh(token);
      showFeedback({ tone: "success", title: "Página publicada", message: "A versão foi publicada. Sites com leitura dinâmica habilitada recebem a atualização automaticamente." });
    }, "publish");
  }
  async function restore(id:string){
    if (!token || busy) return;
    if (!(await confirm({
      title: "Restaurar versão no rascunho?",
      description: "A versão escolhida substituirá o conteúdo atual do rascunho, inclusive as alterações ainda sem salvar.",
      action: "Restaurar rascunho",
      cancel: "Manter rascunho atual",
      tone: "danger",
    }))) return;
    void work(async()=>{
      await siteRequest(token,"/cms/site-layout/restore/"+id,"POST");
      await refresh(token);showFeedback({ tone: "success", title: "Versão recuperada", message: "O rascunho foi restaurado. Confira as informações antes de publicar." });
    });
  }
  function applyRiachinhoSuggestion(suggestion:RiachinhoParsedSuggestion){
    if(suggestion.target==="alts"&&suggestion.alts?.length){
      const items=layout.gallery.items.map((item,i)=>({
        ...item,
        alt:suggestion.alts?.[i]??item.alt,
      }));
      update({...layout,gallery:{...layout.gallery,items}});
    }else if(suggestion.target==="gallery"){
      update({
        ...layout,
        gallery:{
          ...layout.gallery,
          title:suggestion.title??layout.gallery.title,
          accent:suggestion.accent??layout.gallery.accent,
          description:suggestion.description??layout.gallery.description,
        },
      });
    }else{
      update({
        ...layout,
        hero:{
          ...layout.hero,
          description:suggestion.description??suggestion.title??layout.hero.description,
        },
      });
    }
    setTab("conteudo");
    setNotice("Sugestão aplicada. Revise o texto e salve o rascunho.");
  }

  const identity = layout.identity ?? SITE_IDENTITY_PHOTO;
  const galleryPhoto = typeof imageSlot === "number" ? layout.gallery.items[imageSlot] : undefined;
  const selectedPhoto = imageSlot === "hero" ? layout.hero : galleryPhoto ?? identity;

  return <AppShell active="site" meta="Mídia e conteúdo">
    <div className={s.page} id="capa">
    {confirmation}
      <PageHeader appearance="workspace" heading="h1" title="Mídia e conteúdo"
        description="Edite as fotos, a capa e os textos do portal da igreja."
        actions={<a className={ui.workspaceSecondary} href={withBasePath("/")} target="_blank" rel="noopener">
          Ver portal <UIIcon name="arrow" size={16} />
        </a>} />
      {!configured&&<div className={s.message}>O ambiente de edição ainda não está conectado. A página pública permanece como está.</div>}
      {error&&<div className={s.error} role="alert">{error}</div>}
      {notice&&<div className={s.notice} role="status">{notice}</div>}
      {checking&&<div role="status" className={s.message}>Verificando acesso…</div>}
      {!checking&&configured&&!token&&<section className={s.loginWrap}>
        <div><span className={s.eyebrow}>CONTA AUTORIZADA</span><h2>Entre para administrar o site</h2><p>Use sua conta de editor ou publicador. Nenhuma mudança será publicada automaticamente.</p></div>
        <form onSubmit={login} className={s.form}>
          <label>E-mail<input type="email" required autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>
          <label>Senha<input type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
          <button disabled={busy} type="submit" className={s.primary}>Entrar no editor</button>
        </form>
      </section>}
      {token&&<div className={s.workspace} aria-busy={busy}>
        <EditorialFlow dirty={dirty} saved={Boolean(draftUpdatedAt)} canPublish={canPublish} />
        <div className={s.actionbar}>
          <div><strong>{dirty?"Alterações não salvas":published?"Página publicada":"Página padrão no ar"}</strong><span>{dirty?"Salve o rascunho antes de publicar.":canPublish?"Confira a prévia e publique quando estiver pronto.":"O rascunho fica salvo até um publicador autorizado publicar."}</span></div>
          <div className={s.actions}>
            <button type="button" disabled={busy} className={ui.workspaceQuiet} onClick={() => void reloadDraft()}>{editorialActionLabel(busy, pending, "reload")}</button>
            <button type="button" disabled={busy||!dirty} className={dirty ? ui.workspacePrimary : ui.workspaceSecondary} onClick={save}>{editorialActionLabel(busy, pending, "save")}</button>
            {canPublish && <button type="button" disabled={busy||dirty||!draftUpdatedAt} className={dirty ? ui.workspaceSecondary : ui.workspacePrimary} onClick={() => void publish()}>{editorialActionLabel(busy, pending, "publish")}</button>}
          </div>
        </div>
        {!canPublish&&<p className={s.warning} role="status">Seu perfil pode preparar e salvar o site. A publicação precisa ser feita por um pastor ou publicador autorizado.</p>}
        <div className={s.columns}>
          <section className={s.editor} aria-label="Controles de edição" inert={busy}>
            <div className={s.tabs} role="group" aria-label="Ferramentas do editor">
              {tabs.map(item=><button type="button" key={item.key} className={tab===item.key?s.activeTab:s.tab} aria-pressed={tab===item.key} onClick={()=>setTab(item.key)}><UIIcon name={item.icon} size={17} />{item.label}</button>)}
            </div>
            {tab==="conteudo"&&<div className={s.controls}>
              <div className={s.editorHeading}><h2>Textos da página</h2><button type="button" className={ui.workspaceQuiet} onClick={() => setTab("vivi")}>Ajuda de redação</button></div>
              <h3>Capa principal</h3>
              <label>Frase da capa<textarea rows={3} maxLength={500} value={layout.hero.description} onChange={e=>setHero("description",e.target.value)}/></label>
              <h3>Galeria</h3>
              <label>Título da galeria<input maxLength={110} value={layout.gallery.title} onChange={e=>setGallery("title",e.target.value)}/></label>
              <label>Destaque<input maxLength={110} value={layout.gallery.accent} onChange={e=>setGallery("accent",e.target.value)}/></label>
              <label>Descrição<textarea rows={3} maxLength={500} value={layout.gallery.description} onChange={e=>setGallery("description",e.target.value)}/></label>
            </div>}
            {tab==="imagens"&&<div className={s.controls}>
              <h2>Fotos do portal</h2>
              <p>Escolha onde a foto vai aparecer. Depois, selecione uma imagem do acervo ou envie um arquivo.</p>
              <div className={s.photoTargets} role="group" aria-label="Local da foto">
                <button className={ui.workspaceSecondary} type="button" aria-pressed={imageSlot==="hero"} onClick={()=>setImageSlot("hero")}>Capa</button>
                <button className={ui.workspaceSecondary} type="button" aria-pressed={imageSlot==="identity"} onClick={()=>setImageSlot("identity")}>Quem somos</button>
                <button className={ui.workspaceSecondary} type="button" aria-pressed={typeof imageSlot==="number"} onClick={()=>setImageSlot(typeof imageSlot==="number"?imageSlot:0)}>Galeria</button>
              </div>
              {typeof imageSlot==="number"&&<label>Foto da galeria
                <select value={imageSlot} onChange={event=>setImageSlot(Number(event.target.value))}>
                  {layout.gallery.items.map((item,index)=><option value={index} key={index}>{item.title || `Foto ${index+1}`}</option>)}
                </select>
              </label>}
              <figure className={s.photoPreview}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={s.currentPhoto} src={imageUrl(selectedPhoto.imageUrl)} alt={"alt" in selectedPhoto ? selectedPhoto.alt : "Foto de capa do portal"} />
                <figcaption>Foto selecionada</figcaption>
              </figure>
              {imageSlot==="identity"&&<label>Descrição acessível<input maxLength={220} value={identity.alt}
                onChange={event=>update({...layout,identity:{...identity,alt:event.target.value}})} /></label>}
              {typeof imageSlot==="number"&&galleryPhoto&&<details className={s.photoFields} key={imageSlot}>
                <summary>Título, legenda e descrição</summary>
                <label>Título<input maxLength={55} value={galleryPhoto.title} onChange={e=>changePhotoText(imageSlot,"title",e.target.value)}/></label>
                <label>Legenda<input maxLength={80} value={galleryPhoto.subtitle} onChange={e=>changePhotoText(imageSlot,"subtitle",e.target.value)}/></label>
                <label>Descrição acessível<input maxLength={220} value={galleryPhoto.alt} onChange={e=>changePhotoText(imageSlot,"alt",e.target.value)}/></label>
              </details>}
              <SiteMediaLibrary token={token} onChoose={setPhoto}/>
            </div>}
            {tab==="aparencia"&&<div className={s.controls}>
              <h2>Aparência</h2><p>Escolha a cor de destaque e confira o resultado ao lado.</p>
              <div className={s.palettes}>
                {(["dourado","verde","marfim"] as const).map(key=><button key={key} type="button" aria-pressed={layout.appearance===key} className={layout.appearance===key?s.paletteSelected:s.palette}
                  onClick={()=>update({...layout,appearance:key})}><span className={s.swatch} data-theme={key}/><strong>{key==="dourado"?"Preto e branco":key==="verde"?"Verde acolhedor":"Marfim claro"}</strong><small>{layout.appearance===key?"Selecionado":"Aplicar paleta"}</small></button>)}
              </div>
            </div>}
            {tab==="estrutura"&&<div className={s.controls}>
              <h2>Seções da página inicial</h2>
              <ul className={s.sections}>{optionalSections.map(key=><li key={key}>
                <strong>{sectionNames[key]}</strong>
                <label className={s.toggle}><input type="checkbox" checked={!layout.hidden.includes(key)} onChange={()=>toggle(key)}/>Exibir {sectionNames[key].toLocaleLowerCase("pt-BR")}</label>
              </li>)}</ul>
            </div>}
            {tab==="vivi"&&<div className={s.controls}><button type="button" className={ui.workspaceQuiet} onClick={() => setTab("conteudo")}>Voltar aos textos</button><ViviEditorialAssistant token={token} layout={layout} onApplySuggestion={applyRiachinhoSuggestion}/></div>}
            {tab==="historico"&&<div className={s.controls}>
              <h2>Histórico de publicações</h2><p>Restaure uma versão ao rascunho. Nada é substituído no site sem nova publicação.</p>
              {!revisions.length&&<p>Nenhuma versão publicada no histórico.</p>}
              {revisions.map((revision,index)=><div className={s.historyItem} key={revision.id}><span><strong>Versão {revisions.length-index}</strong><small>{new Date(revision.date).toLocaleString("pt-BR")}</small></span>
                <button type="button" disabled={busy} onClick={()=>restore(revision.id)}>Restaurar rascunho</button></div>)}
            </div>}
          </section>
          <section className={s.preview} aria-label="Pré-visualização da página">
            <div className={s.previewHead}><div><span className={s.mutedLabel}>{previewMode==="leitor"?"O QUE O LEITOR VÊ":"RASCUNHO DA EQUIPE"}</span><strong>{previewMode==="leitor"?"Versão publicada":"Prévia do rascunho"}</strong></div>
              <div className={s.deviceSwitch}>
                <button type="button" aria-pressed={previewMode==="rascunho"} onClick={()=>setPreviewMode("rascunho")}>Rascunho</button>
                <button type="button" aria-pressed={previewMode==="leitor"} onClick={()=>setPreviewMode("leitor")}>Como leitor</button>
                <button type="button" aria-pressed={previewDevice==="desktop"} onClick={()=>setPreviewDevice("desktop")}>Computador</button>
                <button type="button" aria-pressed={previewDevice==="mobile"} onClick={()=>setPreviewDevice("mobile")}>Celular</button>
              </div>
            </div>
            <p className={s.previewLegend}>Prévia do conteúdo e da composição. Agenda, grupos, transmissões e demais conteúdos dinâmicos são consultados no portal.</p>
            {previewMode==="leitor"
              ? <SiteReaderPreview published={published} device={previewDevice}/>
              : <SiteLayoutCanvas layout={layout} device={previewDevice}/>}
          </section>
        </div>
      </div>}
    </div>
  </AppShell>;
}
