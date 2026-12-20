// Source labels separated from their translations by |. Locale order below.
// English is the source of truth. Only the active column is indexed at runtime.
export const languages = Object.freeze({
  en: 'English',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  pt: 'Português (Brasil)',
  zh: '简体中文',
  ja: '日本語',
  ko: '한국어',
  it: 'Italiano',
})

export const dictionary = `
Language|Idioma|Langue|Sprache|Idioma|语言|言語|언어|Lingua
File|Archivo|Fichier|Datei|Arquivo|文件|ファイル|파일|File
File menu|Menú Archivo|Menu Fichier|Dateimenü|Menu Arquivo|文件菜单|ファイルメニュー|파일 메뉴|Menu File
Projects|Proyectos|Projets|Projekte|Projetos|项目|プロジェクト|프로젝트|Progetti
Project|Proyecto|Projet|Projekt|Projeto|项目|プロジェクト|프로젝트|Progetto
Find anything|Buscar|Rechercher|Suchen|Pesquisar|全局搜索|すべて検索|통합 검색|Cerca
Search everything|Buscar en todo|Rechercher partout|Alles durchsuchen|Pesquisar tudo|全局搜索|すべて検索|전체 검색|Cerca ovunque
Find in cure8daw|Buscar en CURE8|Rechercher dans CURE8|In CURE8 suchen|Pesquisar no CURE8|在 CURE8 中搜索|CURE8 内を検索|CURE8에서 검색|Cerca in CURE8
Search projects, tracks, notes and tools|Buscar proyectos, pistas, notas y herramientas|Chercher projets, pistes, notes et outils|Projekte, Spuren, Noten und Werkzeuge suchen|Buscar projetos, faixas, notas e ferramentas|搜索项目、音轨、音符和工具|プロジェクト、トラック、音符、ツールを検索|프로젝트, 트랙, 음표, 도구 검색|Cerca progetti, tracce, note e strumenti
Library|Biblioteca|Bibliothèque|Bibliothek|Biblioteca|素材库|ライブラリ|라이브러리|Libreria
File library|Biblioteca de archivos|Bibliothèque de fichiers|Dateibibliothek|Biblioteca de arquivos|文件库|ファイルライブラリ|파일 라이브러리|Libreria file
Search and organize music folders|Buscar y organizar carpetas de música|Rechercher et classer les dossiers musicaux|Musikordner suchen und ordnen|Buscar e organizar pastas de música|搜索并整理音乐文件夹|音楽フォルダを検索・整理|음악 폴더 검색 및 정리|Cerca e organizza cartelle musicali
New tab|Nueva pestaña|Nouvel onglet|Neuer Tab|Nova aba|新标签页|新規タブ|새 탭|Nuova scheda
New project tab|Nueva pestaña de proyecto|Nouvel onglet de projet|Neuer Projekt-Tab|Nova aba de projeto|新项目标签页|新規プロジェクトタブ|새 프로젝트 탭|Nuova scheda progetto
New project|Nuevo proyecto|Nouveau projet|Neues Projekt|Novo projeto|新建项目|新規プロジェクト|새 프로젝트|Nuovo progetto
Close tab|Cerrar pestaña|Fermer l’onglet|Tab schließen|Fechar aba|关闭标签页|タブを閉じる|탭 닫기|Chiudi scheda
Close project tab|Cerrar pestaña de proyecto|Fermer l’onglet de projet|Projekt-Tab schließen|Fechar aba do projeto|关闭项目标签页|プロジェクトタブを閉じる|프로젝트 탭 닫기|Chiudi scheda progetto
Open|Abrir|Ouvrir|Öffnen|Abrir|打开|開く|열기|Apri
Open or import|Abrir o importar|Ouvrir ou importer|Öffnen oder importieren|Abrir ou importar|打开或导入|開く・読み込む|열기 또는 가져오기|Apri o importa
Open Logic or project folder|Abrir Logic o carpeta de proyecto|Ouvrir Logic ou un dossier de projet|Logic oder Projektordner öffnen|Abrir Logic ou pasta de projeto|打开 Logic 或项目文件夹|Logic またはプロジェクトフォルダを開く|Logic 또는 프로젝트 폴더 열기|Apri Logic o cartella progetto
Open recovery|Abrir copia de recuperación|Ouvrir la sauvegarde|Sicherung öffnen|Abrir recuperação|打开恢复副本|復元データを開く|복구본 열기|Apri ripristino
Open demo|Abrir demo|Ouvrir la démo|Demo öffnen|Abrir demo|打开示例|デモを開く|데모 열기|Apri demo
Save|Guardar|Enregistrer|Speichern|Salvar|保存|保存|저장|Salva
Save as|Guardar como|Enregistrer sous|Speichern unter|Salvar como|另存为|名前を付けて保存|다른 이름으로 저장|Salva con nome
Import|Importar|Importer|Importieren|Importar|导入|読み込み|가져오기|Importa
Import audio|Importar audio|Importer de l’audio|Audio importieren|Importar áudio|导入音频|音声を読み込む|오디오 가져오기|Importa audio
Export|Exportar|Exporter|Exportieren|Exportar|导出|書き出し|내보내기|Esporta
Export audio or MIDI|Exportar audio o MIDI|Exporter audio ou MIDI|Audio oder MIDI exportieren|Exportar áudio ou MIDI|导出音频或 MIDI|音声または MIDI を書き出す|오디오 또는 MIDI 내보내기|Esporta audio o MIDI
Rename project|Renombrar proyecto|Renommer le projet|Projekt umbenennen|Renomear projeto|重命名项目|プロジェクト名を変更|프로젝트 이름 바꾸기|Rinomina progetto
Rename|Renombrar|Renommer|Umbenennen|Renomear|重命名|名前を変更|이름 바꾸기|Rinomina
Settings|Ajustes|Réglages|Einstellungen|Configurações|设置|設定|설정|Impostazioni
Theme studio|Editor de temas|Atelier de thèmes|Themeneditor|Editor de temas|主题编辑器|テーマ編集|테마 편집기|Editor temi
Extensions|Extensiones|Extensions|Erweiterungen|Extensões|扩展|拡張機能|확장 기능|Estensioni
Keyboard shortcuts|Atajos de teclado|Raccourcis clavier|Tastenkürzel|Atalhos de teclado|键盘快捷键|キーボードショートカット|키보드 단축키|Scorciatoie da tastiera
Quick controls|Controles rápidos|Commandes rapides|Schnellzugriff|Controles rápidos|快捷操作|クイック操作|빠른 조작|Comandi rapidi
Undo|Deshacer|Annuler|Rückgängig|Desfazer|撤销|元に戻す|실행 취소|Annulla
Redo|Rehacer|Rétablir|Wiederholen|Refazer|重做|やり直す|다시 실행|Ripeti
Close|Cerrar|Fermer|Schließen|Fechar|关闭|閉じる|닫기|Chiudi
Minimize|Minimizar|Réduire|Minimieren|Minimizar|最小化|最小化|최소화|Riduci
Maximize or restore|Maximizar o restaurar|Agrandir ou restaurer|Maximieren oder wiederherstellen|Maximizar ou restaurar|最大化或还原|最大化・元に戻す|최대화 또는 복원|Ingrandisci o ripristina
Done|Listo|Terminé|Fertig|Pronto|完成|完了|완료|Fine
Apply|Aplicar|Appliquer|Anwenden|Aplicar|应用|適用|적용|Applica
Cancel|Cancelar|Annuler|Abbrechen|Cancelar|取消|キャンセル|취소|Annulla
Discard|Descartar|Ignorer|Verwerfen|Descartar|放弃|破棄|버리기|Scarta
Clear|Borrar|Effacer|Leeren|Limpar|清空|クリア|지우기|Svuota
Delete|Eliminar|Supprimer|Löschen|Excluir|删除|削除|삭제|Elimina
Reset|Restablecer|Réinitialiser|Zurücksetzen|Redefinir|重置|リセット|초기화|Reimposta
Default|Predeterminado|Par défaut|Standard|Padrão|默认|既定|기본값|Predefinito
Restore defaults|Restaurar valores iniciales|Rétablir les réglages par défaut|Standard wiederherstellen|Restaurar padrões|恢复默认设置|既定値に戻す|기본값 복원|Ripristina predefiniti
Continue|Continuar|Continuer|Weiter|Continuar|继续|続行|계속|Continua
Next|Siguiente|Suivant|Weiter|Próximo|下一步|次へ|다음|Avanti
Previous|Anterior|Précédent|Zurück|Anterior|上一步|前へ|이전|Precedente
Back|Atrás|Retour|Zurück|Voltar|返回|戻る|뒤로|Indietro
Ready|Listo|Prêt|Bereit|Pronto|就绪|準備完了|준비됨|Pronto
Working|Procesando|En cours|In Arbeit|Processando|处理中|処理中|작업 중|In corso
On|Activado|Activé|An|Ativado|开|オン|켜기|Attivo
Off|Desactivado|Désactivé|Aus|Desativado|关|オフ|끄기|Disattivo
All|Todo|Tout|Alle|Tudo|全部|すべて|모두|Tutto
Files|Archivos|Fichiers|Dateien|Arquivos|文件|ファイル|파일|File
Tracks|Pistas|Pistes|Spuren|Faixas|音轨|トラック|트랙|Tracce
Clips|Clips|Clips|Clips|Clipes|片段|クリップ|클립|Clip
Notes|Notas|Notes|Noten|Notas|音符|音符|음표|Note
Tools|Herramientas|Outils|Werkzeuge|Ferramentas|工具|ツール|도구|Strumenti
Chat|Chat|Discussion|Chat|Chat|聊天|チャット|채팅|Chat
Move|Mover|Déplacer|Verschieben|Mover|移动|移動|이동|Sposta
Name|Nombre|Nom|Name|Nome|名称|名前|이름|Nome
Search|Buscar|Rechercher|Suchen|Buscar|搜索|検索|검색|Cerca
Add folder|Añadir carpeta|Ajouter un dossier|Ordner hinzufügen|Adicionar pasta|添加文件夹|フォルダ追加|폴더 추가|Aggiungi cartella
Add files|Añadir archivos|Ajouter des fichiers|Dateien hinzufügen|Adicionar arquivos|添加文件|ファイル追加|파일 추가|Aggiungi file
Add folders|Añadir carpetas|Ajouter des dossiers|Ordner hinzufügen|Adicionar pastas|添加文件夹|フォルダ追加|폴더 추가|Aggiungi cartelle
Scan VST folders|Buscar en carpetas VST|Analyser les dossiers VST|VST-Ordner scannen|Verificar pastas VST|扫描 VST 文件夹|VST フォルダを検索|VST 폴더 검색|Analizza cartelle VST
Folder|Carpeta|Dossier|Ordner|Pasta|文件夹|フォルダ|폴더|Cartella
Choose a folder|Elegir carpeta|Choisir un dossier|Ordner auswählen|Escolher pasta|选择文件夹|フォルダを選択|폴더 선택|Scegli cartella
Organize copies|Organizar copias|Classer les copies|Kopien ordnen|Organizar cópias|整理副本|コピーを整理|복사본 정리|Organizza copie
By type|Por tipo|Par type|Nach Typ|Por tipo|按类型|種類別|유형순|Per tipo
Most recent|Más recientes|Plus récents|Neueste|Mais recentes|最新|新しい順|최신순|Più recenti
Largest|Más grandes|Plus volumineux|Größte|Maiores|最大|大きい順|크기순|Più grandi
Search names, folders or formats|Buscar nombres, carpetas o formatos|Chercher noms, dossiers ou formats|Namen, Ordner oder Formate suchen|Buscar nomes, pastas ou formatos|搜索名称、文件夹或格式|名前・フォルダ・形式を検索|이름, 폴더 또는 형식 검색|Cerca nomi, cartelle o formati
Writing tools|Composición|Composition|Komposition|Composição|创作工具|作曲ツール|작곡 도구|Composizione
Genre starters|Plantillas de género|Modèles par genre|Genre-Vorlagen|Modelos por gênero|风格模板|ジャンル別テンプレート|장르별 템플릿|Modelli per genere
Music suggestions|Sugerencias musicales|Suggestions musicales|Musikvorschläge|Sugestões musicais|音乐建议|作曲の提案|음악 제안|Suggerimenti musicali
History settings|Ajustes del historial|Réglages de l’historique|Verlauf einstellen|Configurações do histórico|历史记录设置|履歴設定|기록 설정|Impostazioni cronologia
Undo and redo|Deshacer y rehacer|Annuler et rétablir|Rückgängig und wiederholen|Desfazer e refazer|撤销与重做|元に戻す・やり直す|실행 취소 및 다시 실행|Annulla e ripeti
Undo steps|Pasos para deshacer|Niveaux d’annulation|Rückgängig-Schritte|Etapas para desfazer|撤销步数|取り消し回数|실행 취소 단계|Livelli di annullamento
Memory per project|Memoria por proyecto|Mémoire par projet|Speicher pro Projekt|Memória por projeto|每个项目的内存|プロジェクトごとのメモリ|프로젝트별 메모리|Memoria per progetto
Apply limits|Aplicar límites|Appliquer les limites|Grenzen anwenden|Aplicar limites|应用限制|上限を適用|한도 적용|Applica limiti
Reset studio settings|Restablecer ajustes del estudio|Réinitialiser le studio|Studio zurücksetzen|Redefinir configurações do estúdio|重置工作室设置|スタジオ設定をリセット|스튜디오 설정 초기화|Ripristina impostazioni studio
Reset settings|Restablecer ajustes|Réinitialiser les réglages|Einstellungen zurücksetzen|Redefinir configurações|重置设置|設定をリセット|설정 초기화|Ripristina impostazioni
Guided lessons|Lecciones guiadas|Leçons guidées|Geführte Lektionen|Aulas guiadas|引导教程|ガイド付きレッスン|가이드 레슨|Lezioni guidate
Practice copy|Copia de práctica|Copie d’exercice|Übungskopie|Cópia de prática|练习副本|練習用コピー|연습용 사본|Copia di prova
Start lesson|Empezar lección|Commencer la leçon|Lektion starten|Iniciar aula|开始教程|レッスン開始|레슨 시작|Inizia lezione
Next step|Paso siguiente|Étape suivante|Nächster Schritt|Próxima etapa|下一步|次のステップ|다음 단계|Passo successivo
Finish|Finalizar|Terminer|Abschließen|Concluir|结束|終了|마치기|Termina
Keep editing|Seguir editando|Continuer à modifier|Weiter bearbeiten|Continuar editando|继续编辑|編集を続行|계속 편집|Continua a modificare
Save copy|Guardar copia|Enregistrer une copie|Kopie speichern|Salvar cópia|保存副本|コピーを保存|사본 저장|Salva copia
Back to project|Volver al proyecto|Retour au projet|Zurück zum Projekt|Voltar ao projeto|返回项目|プロジェクトに戻る|프로젝트로 돌아가기|Torna al progetto
Ask model|Consultar al modelo|Demander au modèle|Modell fragen|Perguntar ao modelo|询问模型|モデルに聞く|모델에 묻기|Chiedi al modello
Choose a lesson|Elegir lección|Choisir une leçon|Lektion auswählen|Escolher aula|选择教程|レッスンを選択|레슨 선택|Scegli lezione
Try it|Probar|Essayer|Ausprobieren|Experimentar|试用|試す|시도|Prova
Close copy|Cerrar copia|Fermer la copie|Kopie schließen|Fechar cópia|关闭副本|コピーを閉じる|사본 닫기|Chiudi copia
Accept|Aceptar|Accepter|Annehmen|Aceitar|接受|採用|수락|Accetta
Skip|Omitir|Passer|Überspringen|Pular|跳过|スキップ|건너뛰기|Salta
Suggestions|Sugerencias|Suggestions|Vorschläge|Sugestões|建议|提案|제안|Suggerimenti
Autocomplete|Autocompletar|Complétion|Autovervollständigung|Autocompletar|自动补全|自動補完|자동 완성|Completamento
Learn style|Aprender estilo|Apprendre le style|Stil lernen|Aprender estilo|学习风格|スタイルを学習|스타일 학습|Impara stile
Genre|Género|Genre|Genre|Gênero|风格|ジャンル|장르|Genere
Tempo|Tempo|Tempo|Tempo|Andamento|速度|テンポ|템포|Tempo
History|Historial|Historique|Verlauf|Histórico|历史记录|履歴|기록|Cronologia
Session changes|Cambios de sesión|Modifications de la session|Sitzungsverlauf|Alterações da sessão|会话更改|セッションの変更|세션 변경 사항|Modifiche sessione
Changes|Cambios|Modifications|Änderungen|Alterações|更改|変更|변경 사항|Modifiche
New conversation|Nueva conversación|Nouvelle discussion|Neuer Chat|Nova conversa|新对话|新しい会話|새 대화|Nuova conversazione
Co-producer|Coproductor|Coproducteur|Co-Produzent|Coprodutor|制作助手|共同プロデューサー|공동 프로듀서|Coproduttore
Chord ideas|Ideas de acordes|Idées d’accords|Akkordideen|Ideias de acordes|和弦灵感|コードのアイデア|코드 아이디어|Idee di accordi
Insert progression|Insertar progresión|Insérer la suite|Akkordfolge einfügen|Inserir progressão|插入和弦进行|コード進行を挿入|코드 진행 삽입|Inserisci progressione
Try an edit|Prueba una edición|Essayer une modification|Bearbeitung testen|Teste uma edição|试试编辑|編集を試す|편집 시도|Prova una modifica
Write a counter-melody|Crear una contramelodía|Écrire un contrechant|Gegenmelodie schreiben|Criar contramelodia|创作副旋律|対旋律を作る|대선율 작성|Scrivi un controcanto
Build a four-bar groove|Crear un ritmo de cuatro compases|Créer un rythme sur quatre mesures|Groove für vier Takte erstellen|Criar ritmo de quatro compassos|创建四小节律动|4小節のリズムを作る|4마디 리듬 만들기|Crea un ritmo di quattro battute
Humanize the selected clip|Humanizar el clip seleccionado|Humaniser le clip sélectionné|Ausgewählten Clip humanisieren|Humanizar o clipe selecionado|让所选片段更自然|選択クリップを自然な演奏にする|선택한 클립에 자연스러움 더하기|Umanizza la clip selezionata
Bring your own agent|Conecta tu asistente|Connecter votre assistant|Eigenen Agenten verbinden|Conecte seu agente|接入自己的助手|独自のエージェントを接続|내 에이전트 연결|Connetti il tuo agente
Describe an edit to your project|Describe un cambio en el proyecto|Décrivez une modification du projet|Änderung am Projekt beschreiben|Descreva uma edição no projeto|描述对项目的修改|プロジェクトの変更内容を入力|프로젝트 편집 내용 입력|Descrivi una modifica al progetto
Ask|Preguntar|Demander|Fragen|Perguntar|提问|質問|질문|Chiedi
Edit|Editar|Modifier|Bearbeiten|Editar|编辑|編集|편집|Modifica
Send|Enviar|Envoyer|Senden|Enviar|发送|送信|보내기|Invia
AI connections|Conexiones de IA|Connexions IA|KI-Verbindungen|Conexões de IA|AI 连接|AI 接続|AI 연결|Connessioni IA
Manage connections|Gestionar conexiones|Gérer les connexions|Verbindungen verwalten|Gerenciar conexões|管理连接|接続を管理|연결 관리|Gestisci connessioni
Clip|Clip|Clip|Clip|Clipe|片段|クリップ|클립|Clip
Score|Partitura|Partition|Noten|Partitura|乐谱|楽譜|악보|Spartito
Device|Equipo|Module|Gerät|Dispositivo|设备|デバイス|장치|Dispositivo
Stacked|Capas|Calques|Ebenen|Camadas|叠层|レイヤー|레이어|Livelli
Mix|Mezcla|Mixage|Mix|Mix|混音|ミックス|믹스|Mix
Theory|Teoría|Théorie|Theorie|Teoria|乐理|楽理|이론|Teoria
Visuals|Visuales|Visuels|Visuals|Visuais|视觉|ビジュアル|시각화|Visuali
Freeze|Congelar|Geler|Einfrieren|Congelar|冻结|フリーズ|동결|Congela
Unfreeze|Descongelar|Dégeler|Auftauen|Descongelar|解冻|解除|해제|Scongela
Plug-ins|Plugins|Plug-ins|Plug-ins|Plugins|插件|プラグイン|플러그인|Plug-in
New track|Nueva pista|Nouvelle piste|Neue Spur|Nova faixa|新音轨|新規トラック|새 트랙|Nuova traccia
Add track|Añadir pista|Ajouter une piste|Spur hinzufügen|Adicionar faixa|添加音轨|トラック追加|트랙 추가|Aggiungi traccia
New clip|Nuevo clip|Nouveau clip|Neuer Clip|Novo clipe|新片段|新規クリップ|새 클립|Nuova clip
New MIDI clip|Nuevo clip MIDI|Nouveau clip MIDI|Neuer MIDI-Clip|Novo clipe MIDI|新 MIDI 片段|新規 MIDI クリップ|새 MIDI 클립|Nuova clip MIDI
Track|Pista|Piste|Spur|Faixa|音轨|トラック|트랙|Traccia
Selected track|Pista seleccionada|Piste sélectionnée|Ausgewählte Spur|Faixa selecionada|所选音轨|選択トラック|선택 트랙|Traccia selezionata
Track color|Color de pista|Couleur de piste|Spurfarbe|Cor da faixa|音轨颜色|トラックの色|트랙 색상|Colore traccia
Copy track|Copiar pista|Copier la piste|Spur kopieren|Copiar faixa|复制音轨|トラックをコピー|트랙 복사|Copia traccia
Delete track|Eliminar pista|Supprimer la piste|Spur löschen|Excluir faixa|删除音轨|トラックを削除|트랙 삭제|Elimina traccia
Duplicate track|Duplicar pista|Dupliquer la piste|Spur duplizieren|Duplicar faixa|创建音轨副本|トラックを複製|트랙 복제|Duplica traccia
Rename or recolor|Cambiar nombre o color|Renommer ou recolorer|Name oder Farbe ändern|Renomear ou recolorir|重命名或换色|名前・色を変更|이름 또는 색상 변경|Rinomina o ricolora
Move up|Subir|Monter|Nach oben|Mover para cima|上移|上へ|위로|Sposta su
Move down|Bajar|Descendre|Nach unten|Mover para baixo|下移|下へ|아래로|Sposta giù
Duplicate clip|Duplicar clip|Dupliquer le clip|Clip duplizieren|Duplicar clipe|创建片段副本|クリップを複製|클립 복제|Duplica clip
Copy clip|Copiar clip|Copier le clip|Clip kopieren|Copiar clipe|复制片段|クリップをコピー|클립 복사|Copia clip
Reverse audio clip|Invertir clip de audio|Inverser le clip audio|Audioclip umkehren|Inverter clipe de áudio|反转音频片段|音声クリップを逆再生|오디오 클립 반전|Inverti clip audio
Split at playhead|Dividir en el cursor|Scinder au curseur|Am Abspielkopf teilen|Dividir no cursor|在播放头处分割|再生位置で分割|재생 위치에서 분할|Dividi al cursore
Freeze MIDI track|Congelar pista MIDI|Geler la piste MIDI|MIDI-Spur einfrieren|Congelar faixa MIDI|冻结 MIDI 音轨|MIDI トラックをフリーズ|MIDI 트랙 동결|Congela traccia MIDI
Unfreeze MIDI track|Descongelar pista MIDI|Dégeler la piste MIDI|MIDI-Spur auftauen|Descongelar faixa MIDI|解冻 MIDI 音轨|MIDI トラックを解除|MIDI 트랙 해제|Scongela traccia MIDI
Convert audio to MIDI|Convertir audio a MIDI|Convertir l’audio en MIDI|Audio in MIDI umwandeln|Converter áudio em MIDI|将音频转为 MIDI|音声を MIDI に変換|오디오를 MIDI로 변환|Converti audio in MIDI
Suggest|Sugerir|Suggérer|Vorschlagen|Sugerir|建议|提案|제안|Suggerisci
Add notes?|¿Añadir notas?|Ajouter les notes ?|Noten hinzufügen?|Adicionar notas?|添加音符？|音符を追加しますか？|음표를 추가할까요?|Aggiungere note?
Dismiss|Descartar|Fermer|Verwerfen|Dispensar|忽略|閉じる|닫기|Ignora
Another|Otra|Autre|Andere|Outra|换一组|別の候補|다른 제안|Altra
Note suggestions|Notas sugeridas|Notes suggérées|Notenvorschläge|Notas sugeridas|音符建议|音符の提案|음표 제안|Note suggerite
Suggest as I write|Sugerir al componer|Suggérer en composant|Beim Schreiben vorschlagen|Sugerir ao compor|创作时提供建议|作曲中に提案する|작곡 중 제안|Suggerisci mentre scrivo
Auto|Auto|Auto|Auto|Auto|自动|自動|자동|Auto
Melody|Melodía|Mélodie|Melodie|Melodia|旋律|メロディー|멜로디|Melodia
Harmony|Armonía|Harmonie|Harmonie|Harmonia|和声|ハーモニー|화성|Armonia
Drums|Batería|Batterie|Schlagzeug|Bateria|鼓|ドラム|드럼|Batteria
Learn my style|Aprender mi estilo|Apprendre mon style|Stil lernen|Aprender meu estilo|学习我的风格|自分のスタイルを学習|내 스타일 학습|Impara il mio stile
Learn from selected tabs|Aprender de las pestañas seleccionadas|Apprendre des onglets sélectionnés|Aus gewählten Tabs lernen|Aprender com as abas selecionadas|从所选标签页学习|選択したタブから学習|선택한 탭에서 학습|Impara dalle schede selezionate
Forget style|Olvidar estilo|Oublier le style|Stil vergessen|Esquecer estilo|忘记风格|スタイルを削除|스타일 지우기|Dimentica stile
Open project|Abrir proyecto|Ouvrir un projet|Projekt öffnen|Abrir projeto|打开项目|プロジェクトを開く|프로젝트 열기|Apri progetto
Create project|Crear proyecto|Créer un projet|Projekt erstellen|Criar projeto|创建项目|プロジェクト作成|프로젝트 만들기|Crea progetto
Include a backing loop|Añadir bucle de acompañamiento|Inclure une boucle d’accompagnement|Begleitloop hinzufügen|Incluir loop de apoio|添加伴奏循环|伴奏ループを追加|반주 루프 추가|Aggiungi loop di accompagnamento
Start in a new tab|Empezar en otra pestaña|Démarrer dans un nouvel onglet|In neuem Tab starten|Iniciar em nova aba|在新标签页中开始|新しいタブで開始|새 탭에서 시작|Inizia in una nuova scheda
Model suggestion|Sugerencia del modelo|Suggestion du modèle|Modellvorschlag|Sugestão do modelo|模型建议|モデルの提案|모델 제안|Suggerimento del modello
Render options|Opciones de exportación|Options de rendu|Renderoptionen|Opções de renderização|渲染选项|書き出し設定|렌더링 옵션|Opzioni di rendering
Export WAV|Exportar WAV|Exporter en WAV|WAV exportieren|Exportar WAV|导出 WAV|WAV 書き出し|WAV 내보내기|Esporta WAV
Source|Fuente|Source|Quelle|Fonte|来源|ソース|소스|Sorgente
Full mix|Mezcla completa|Mixage complet|Gesamter Mix|Mix completo|完整混音|全体ミックス|전체 믹스|Mix completo
Sample rate|Frecuencia de muestreo|Fréquence d’échantillonnage|Abtastrate|Taxa de amostragem|采样率|サンプルレート|샘플 레이트|Frequenza di campionamento
Bit depth|Profundidad de bits|Résolution en bits|Bittiefe|Profundidade de bits|位深|ビット深度|비트 심도|Profondità in bit
Channels|Canales|Canaux|Kanäle|Canais|声道|チャンネル|채널|Canali
Stereo|Estéreo|Stéréo|Stereo|Estéreo|立体声|ステレオ|스테레오|Stereo
Mono|Mono|Mono|Mono|Mono|单声道|モノラル|모노|Mono
Tail|Cola|Fin de réverbération|Ausklang|Cauda|尾音|余韻|잔향|Coda
Dither|Dither|Dithering|Dither|Dither|抖动|ディザ|디더|Dither
Output level|Nivel de salida|Niveau de sortie|Ausgangspegel|Nível de saída|输出电平|出力レベル|출력 레벨|Livello di uscita
Keep mix level|Mantener nivel de mezcla|Conserver le niveau du mix|Mixpegel beibehalten|Manter nível do mix|保留混音电平|ミックス音量を維持|믹스 레벨 유지|Mantieni livello mix
Rendering|Renderizando|Rendu en cours|Rendern|Renderizando|渲染中|書き出し中|렌더링 중|Rendering
Triangular (TPDF)|Triangular (TPDF)|Triangulaire (TPDF)|Dreieck (TPDF)|Triangular (TPDF)|三角形 (TPDF)|三角分布 (TPDF)|삼각형 (TPDF)|Triangolare (TPDF)
Output|Salida|Sortie|Ausgang|Saída|输出|出力|출력|Uscita
Input|Entrada|Entrée|Eingang|Entrada|输入|入力|입력|Ingresso
Recording input|Entrada de grabación|Entrée d’enregistrement|Aufnahmeeingang|Entrada de gravação|录音输入|録音入力|녹음 입력|Ingresso di registrazione
MIDI keyboard|Teclado MIDI|Clavier MIDI|MIDI-Keyboard|Teclado MIDI|MIDI 键盘|MIDI キーボード|MIDI 키보드|Tastiera MIDI
MIDI channel|Canal MIDI|Canal MIDI|MIDI-Kanal|Canal MIDI|MIDI 通道|MIDI チャンネル|MIDI 채널|Canale MIDI
All channels|Todos los canales|Tous les canaux|Alle Kanäle|Todos os canais|所有通道|全チャンネル|모든 채널|Tutti i canali
All inputs|Todas las entradas|Toutes les entrées|Alle Eingänge|Todas as entradas|所有输入|全入力|모든 입력|Tutti gli ingressi
Detect devices|Detectar dispositivos|Détecter les appareils|Geräte erkennen|Detectar dispositivos|检测设备|デバイス検出|장치 검색|Rileva dispositivi
Refresh|Actualizar|Actualiser|Aktualisieren|Atualizar|刷新|更新|새로고침|Aggiorna
Reset devices|Restablecer dispositivos|Réinitialiser les appareils|Geräte zurücksetzen|Redefinir dispositivos|重置设备|デバイスをリセット|장치 초기화|Ripristina dispositivi
System default|Predeterminado del sistema|Par défaut du système|Systemstandard|Padrão do sistema|系统默认|システム既定|시스템 기본값|Predefinito di sistema
Connect MIDI keyboard|Conectar teclado MIDI|Connecter un clavier MIDI|MIDI-Keyboard verbinden|Conectar teclado MIDI|连接 MIDI 键盘|MIDI キーボードを接続|MIDI 키보드 연결|Collega tastiera MIDI
Stereo mix|Mezcla estéreo|Mixage stéréo|Stereomix|Mix estéreo|立体声混音|ステレオミックス|스테레오 믹스|Mix stereo
All note tracks|Todas las pistas de notas|Toutes les pistes de notes|Alle Notenspuren|Todas as faixas de notas|所有音符轨道|すべてのノートトラック|모든 음표 트랙|Tutte le tracce di note
Split projects|Dividir proyectos|Projets côte à côte|Projekte nebeneinander|Dividir projetos|分屏显示项目|プロジェクト分割表示|프로젝트 분할|Dividi progetti
Split view|Dividir|Scinder|Teilen|Dividir|分屏|分割表示|분할 보기|Dividi
Single view|Vista única|Vue unique|Einzelansicht|Tela única|单屏|単一表示|단일 보기|Vista singola
Project browser|Navegador de proyecto|Navigateur du projet|Projektbrowser|Navegador do projeto|项目浏览器|プロジェクトブラウザ|프로젝트 브라우저|Browser progetto
Stems & MIDI|Pistas y MIDI|Stems et MIDI|Stems & MIDI|Stems e MIDI|分轨与 MIDI|ステムと MIDI|스템과 MIDI|Stem e MIDI
Mic|Micro|Micro|Mikro|Mic|麦克风|マイク|마이크|Mic
Snap|Ajuste|Aimant|Raster|Ajuste|吸附|スナップ|스냅|Aggancia
Overlap|Solapar|Chevauchement|Überlappung|Sobrepor|重叠|重なり|겹침|Sovrapponi
Grid|Rejilla|Grille|Raster|Grade|网格|グリッド|격자|Griglia
Smart|Inteligente|Intelligent|Smart|Inteligente|智能|スマート|스마트|Intelligente
Free|Libre|Libre|Frei|Livre|自由|自由|자유|Libero
Fades|Fundidos|Fondus|Blenden|Fades|淡化|フェード|페이드|Dissolvenze
Layer|Superponer|Superposer|Schichten|Sobrepor|叠加|重ねる|레이어|Sovrapponi
Avoid|Evitar|Éviter|Vermeiden|Evitar|避开|回避|피하기|Evita
Crossfade|Fundido cruzado|Fondu croisé|Kreuzblende|Crossfade|交叉淡化|クロスフェード|크로스페이드|Dissolvenza
Linear fade|Fundido lineal|Fondu linéaire|Lineare Blende|Fade linear|线性淡化|リニアフェード|선형 페이드|Dissolvenza lineare
Velocity|Velocidad|Vélocité|Anschlag|Velocidade|力度|ベロシティ|벨로시티|Dinamica
Quantize all|Cuantizar|Quantifier|Quantisieren|Quantizar|全部量化|全てクオンタイズ|전체 양자화|Quantizza
Scale lock|Fijar escala|Verrou gamme|Skala fixieren|Fixar escala|锁定音阶|スケール固定|스케일 고정|Blocca scala
Theory aids|Guía teórica|Aide musicale|Musikhilfe|Ajuda teórica|乐理辅助|楽理ガイド|이론 도움|Aiuti teorici
Studio settings|Ajustes del estudio|Réglages du studio|Studioeinstellungen|Configurações do estúdio|工作室设置|スタジオ設定|스튜디오 설정|Impostazioni studio
Check mic level|Ver nivel del micrófono|Vérifier le niveau du micro|Mikrofonpegel testen|Testar nível do microfone|检查麦克风电平|マイクレベル確認|마이크 레벨 확인|Verifica livello microfono
MIDI outputs|Salidas MIDI|Sorties MIDI|MIDI-Ausgänge|Saídas MIDI|MIDI 输出|MIDI 出力|MIDI 출력|Uscite MIDI
Sample rate, bit depth and dither|Frecuencia, bits y dither|Fréquence, résolution et dithering|Abtastrate, Bittiefe und Dither|Taxa, resolução e dither|采样率、位深和抖动|サンプルレート、ビット深度、ディザ|샘플 레이트, 비트 심도 및 디더|Frequenza, profondità e dither
Colors, wallpapers and theme files|Colores, fondos y temas|Couleurs, fonds et thèmes|Farben, Hintergründe und Designs|Cores, fundos e temas|颜色、壁纸和主题文件|色・背景・テーマファイル|색상, 배경 및 테마 파일|Colori, sfondi e temi
Check releases|Ver versiones|Voir les versions|Versionen prüfen|Ver versões|检查版本|リリースを確認|버전 확인|Controlla versioni
Browser guide|Guía del navegador|Guide du navigateur|Browserhilfe|Guia do navegador|浏览器指南|ブラウザガイド|브라우저 안내|Guida browser
Clear recovery copies|Borrar copias de recuperación|Effacer les sauvegardes|Sicherungen löschen|Limpar cópias de recuperação|清除恢复副本|復元用コピーを削除|복구 사본 삭제|Cancella copie di ripristino
Audio, MIDI and local models|Audio, MIDI y modelos locales|Audio, MIDI et modèles locaux|Audio, MIDI und lokale Modelle|Áudio, MIDI e modelos locais|音频、MIDI 与本地模型|オーディオ・MIDI・ローカルモデル|오디오, MIDI 및 로컬 모델|Audio, MIDI e modelli locali
Audio, MIDI and browser settings|Ajustes de audio, MIDI y navegador|Réglages audio, MIDI et navigateur|Audio-, MIDI- und Browsereinstellungen|Ajustes de áudio, MIDI e navegador|音频、MIDI 和浏览器设置|音声・MIDI・ブラウザ設定|오디오, MIDI 및 브라우저 설정|Impostazioni audio, MIDI e browser
Play|Reproducir|Lire|Wiedergabe|Reproduzir|播放|再生|재생|Riproduci
Pause|Pausa|Pause|Pause|Pausar|暂停|一時停止|일시정지|Pausa
Stop|Detener|Arrêter|Stopp|Parar|停止|停止|정지|Ferma
Record|Grabar|Enregistrer|Aufnehmen|Gravar|录音|録音|녹음|Registra
Return to start|Volver al inicio|Retour au début|Zurück zum Anfang|Voltar ao início|返回开头|先頭に戻る|처음으로|Torna all’inizio
Play or pause|Reproducir o pausar|Lecture ou pause|Wiedergabe oder Pause|Reproduzir ou pausar|播放或暂停|再生・一時停止|재생 또는 일시정지|Riproduci o metti in pausa
Play forward or pause|Reproducir o pausar|Lecture avant ou pause|Abspielen oder pausieren|Reproduzir ou pausar|正向播放或暂停|順再生・一時停止|정방향 재생 또는 일시정지|Riproduci o metti in pausa
Stop and rewind|Detener y rebobinar|Arrêt et retour au début|Stoppen und zurückspulen|Parar e voltar ao início|停止并倒回|停止して巻き戻す|정지 및 되감기|Ferma e riavvolgi
Loop project|Repetir proyecto|Lire le projet en boucle|Projekt wiederholen|Repetir projeto|循环播放项目|プロジェクトをループ|프로젝트 반복|Ripeti progetto
Metronome|Metrónomo|Métronome|Metronom|Metrônomo|节拍器|メトロノーム|메트로놈|Metronomo
Key and scale|Tonalidad y escala|Tonalité et gamme|Tonart und Skala|Tonalidade e escala|调性与音阶|キーとスケール|조성 및 스케일|Tonalità e scala
Master volume|Volumen principal|Volume général|Gesamtlautstärke|Volume geral|主音量|マスター音量|마스터 볼륨|Volume principale
Mute|Silenciar|Muet|Stumm|Silenciar|静音|ミュート|음소거|Silenzia
Solo|Solo|Solo|Solo|Solo|独奏|ソロ|솔로|Solo
Record arm|Preparar grabación|Armer la piste|Aufnahme aktivieren|Armar gravação|启用录音|録音待機|녹음 대기|Arma registrazione
Track instrument|Instrumento de pista|Instrument de piste|Spurinstrument|Instrumento da faixa|音轨乐器|トラック楽器|트랙 악기|Strumento traccia
Scale|Escala|Gamme|Tonleiter|Escala|音阶|スケール|스케일|Scala
Major|Mayor|Majeur|Dur|Maior|大调|長調|장조|Maggiore
Minor|Menor|Mineur|Moll|Menor|小调|短調|단조|Minore
Harmonic major|Mayor armónica|Majeur harmonique|Harmonisch Dur|Maior harmônica|和声大调|和声的長音階|화성 장음계|Maggiore armonica
Harmonic minor|Menor armónica|Mineur harmonique|Harmonisch Moll|Menor harmônica|和声小调|和声的短音階|화성 단음계|Minore armonica
Melodic minor|Menor melódica|Mineur mélodique|Melodisch Moll|Menor melódica|旋律小调|旋律的短音階|가락 단음계|Minore melodica
Major pentatonic|Pentatónica mayor|Pentatonique majeure|Dur-Pentatonik|Pentatônica maior|大调五声音阶|メジャーペンタトニック|장조 펜타토닉|Pentatonica maggiore
Minor pentatonic|Pentatónica menor|Pentatonique mineure|Moll-Pentatonik|Pentatônica menor|小调五声音阶|マイナーペンタトニック|단조 펜타토닉|Pentatonica minore
Root note|Tónica|Tonique|Grundton|Tônica|主音|主音|으뜸음|Tonica
Play scale|Tocar escala|Écouter la gamme|Skala abspielen|Tocar escala|播放音阶|スケールを再生|음계 재생|Riproduci scala
Chord palette|Paleta de acordes|Palette d’accords|Akkordpalette|Paleta de acordes|和弦面板|コードパレット|코드 팔레트|Tavolozza accordi
Sevenths|Séptimas|Septièmes|Septimen|Sétimas|七和弦|セブンス|7화음|Settime
Progression|Progresión|Suite d’accords|Akkordfolge|Progressão|和弦进行|コード進行|코드 진행|Progressione
Preview|Escuchar|Écouter|Vorschau|Prévia|预览|プレビュー|미리 듣기|Anteprima
From MIDI|Desde MIDI|Depuis MIDI|Aus MIDI|Do MIDI|来自 MIDI|MIDI から|MIDI에서|Da MIDI
Circle of fifths|Círculo de quintas|Cycle des quintes|Quintenzirkel|Círculo de quintas|五度圈|五度圏|5도권|Circolo delle quinte
Sheet music|Partitura|Partition|Notenblatt|Partitura|乐谱|楽譜|악보|Spartito
Zoom out|Alejar|Zoom arrière|Verkleinern|Reduzir|缩小|縮小|축소|Riduci
Zoom in|Acercar|Zoom avant|Vergrößern|Ampliar|放大|拡大|확대|Ingrandisci
Zoom in timeline|Acercar línea de tiempo|Agrandir la chronologie|Zeitleiste vergrößern|Ampliar linha do tempo|放大时间线|タイムラインを拡大|타임라인 확대|Ingrandisci timeline
Zoom out notes|Alejar notas|Réduire les notes|Noten verkleinern|Reduzir notas|缩小音符|音符を縮小|음표 축소|Riduci note
Zoom in notes|Acercar notas|Agrandir les notes|Noten vergrößern|Ampliar notas|放大音符|音符を拡大|음표 확대|Ingrandisci note
Audio|Audio|Audio|Audio|Áudio|音频|オーディオ|오디오|Audio
Audio settings|Ajustes de audio|Réglages audio|Audioeinstellungen|Configurações de áudio|音频设置|オーディオ設定|오디오 설정|Impostazioni audio
Review take|Revisar toma|Revoir la prise|Take prüfen|Revisar tomada|检查录音|テイク確認|테이크 검토|Esamina take
Start recording|Empezar a grabar|Démarrer l’enregistrement|Aufnahme starten|Iniciar gravação|开始录音|録音開始|녹음 시작|Avvia registrazione
Stop recording|Detener grabación|Arrêter l’enregistrement|Aufnahme stoppen|Parar gravação|停止录音|録音停止|녹음 정지|Ferma registrazione
Import voice|Importar voz|Importer la voix|Stimme importieren|Importar voz|导入人声|声を読み込む|음성 가져오기|Importa voce
Record microphone|Grabar con micrófono|Enregistrer au micro|Mikrofon aufnehmen|Gravar microfone|麦克风录音|マイク録音|마이크 녹음|Registra microfono
Record mic|Grabar con micro|Enregistrer au micro|Mikrofonaufnahme|Gravar microfone|麦克风录音|マイク録音|마이크 녹음|Registra microfono
Noise reduction|Reducción de ruido|Réduction du bruit|Rauschminderung|Redução de ruído|降噪|ノイズ低減|노이즈 감소|Riduzione rumore
Sound|Sonido|Son|Klang|Som|声音|サウンド|소리|Suono
Select file|Elegir archivo|Choisir un fichier|Datei auswählen|Escolher arquivo|选择文件|ファイル選択|파일 선택|Scegli file
Search by instrument or model|Buscar instrumento o modelo|Chercher un instrument ou un modèle|Instrument oder Modell suchen|Buscar instrumento ou modelo|搜索乐器或型号|楽器またはモデルを検索|악기 또는 모델 검색|Cerca strumento o modello
Scan defaults|Buscar en rutas estándar|Analyser par défaut|Standardpfade prüfen|Verificar pastas padrão|扫描默认目录|標準フォルダを検索|기본 폴더 검색|Analizza cartelle predefinite
MIDI source|Fuente MIDI|Source MIDI|MIDI-Quelle|Fonte MIDI|MIDI 来源|MIDI ソース|MIDI 소스|Sorgente MIDI
Program|Programa|Programme|Programm|Programa|音色|プログラム|프로그램|Programma
Render to track|Renderizar en pista|Rendu sur une piste|Auf Spur rendern|Renderizar em faixa|渲染到音轨|トラックに書き出し|트랙으로 렌더링|Renderizza su traccia
Audition|Escuchar|Écouter|Vorhören|Ouvir|试听|試聴|미리 듣기|Ascolta
Undo takes you back one edit. Redo puts it back. A new edit clears the redo list for this project.|Deshacer retrocede un cambio y Rehacer lo recupera. Un cambio nuevo borra la lista de rehacer de este proyecto.|Annuler revient en arrière et rétablir réapplique la modification. Une nouvelle modification efface la liste des actions à rétablir pour ce projet.|Rückgängig nimmt eine Änderung zurück. Wiederholen stellt sie wieder her. Eine neue Änderung leert die Wiederholungsliste dieses Projekts.|Desfazer reverte uma edição e refazer a recupera. Uma nova edição limpa a lista de alterações a refazer neste projeto.|撤销会退回上一步，重做会恢复该操作。新的编辑会清空此项目的重做列表。|元に戻すと編集を1つ取り消し、やり直すと復元します。新たに編集すると、このプロジェクトのやり直し履歴は消去されます。|실행 취소는 편집 한 단계를 되돌리고 다시 실행은 복원합니다. 새로 편집하면 이 프로젝트의 다시 실행 목록이 지워집니다.|Annulla torna indietro di una modifica. Ripeti la ripristina. Una nuova modifica cancella l’elenco delle azioni da ripetere per questo progetto.
Pick 10 to 2,000 edits and 16 to 2,048 MB. More lets you go further back. Lower the memory limit if your computer slows down.|Elige entre 10 y 2000 cambios y entre 16 y 2048 MB. Cuanto mayor sea el límite, más podrás retroceder. Si el equipo va lento, reduce la memoria.|Choisissez de 10 à 2 000 modifications et de 16 à 2 048 Mo. Une limite élevée permet de remonter plus loin. Réduisez la mémoire si l’ordinateur ralentit.|Wähle 10 bis 2.000 Änderungen und 16 bis 2.048 MB. Höhere Werte erlauben mehr Schritte zurück. Senke das Speicherlimit, wenn der Rechner langsam wird.|Escolha entre 10 e 2.000 edições e entre 16 e 2.048 MB. Limites maiores permitem voltar mais passos. Se o computador ficar lento, reduza a memória.|设置 10 至 2,000 步编辑和 16 至 2,048 MB 内存。上限越高，能回退的步数越多。如果电脑变慢，请降低内存上限。|10～2,000回、16～2,048 MB の範囲で設定します。大きいほど前の状態に戻れます。動作が重い場合はメモリ上限を下げてください。|10~2,000단계와 16~2,048MB 중에서 선택하세요. 값이 크면 더 많이 되돌릴 수 있습니다. 컴퓨터가 느려지면 메모리 한도를 낮추세요.|Scegli da 10 a 2.000 modifiche e da 16 a 2.048 MB. Limiti più alti permettono di tornare più indietro. Se il computer rallenta, riduci la memoria.
This is an estimate for edit history. Shared audio stays outside it. Nothing is reserved in advance. Even a very large edit keeps one undo.|La estimación solo incluye el historial, sin el audio compartido. No se reserva memoria de antemano. Incluso con ediciones grandes puedes deshacer un paso.|L’estimation couvre l’historique hors audio partagé. Aucune mémoire n’est réservée à l’avance. Même une modification volumineuse peut être annulée une fois.|Die Schätzung gilt für den Verlauf ohne gemeinsam genutztes Audio. Speicher wird bei Bedarf belegt. Auch bei sehr großen Änderungen bleibt ein Schritt erhalten.|A estimativa cobre o histórico sem o áudio compartilhado. A memória é usada sob demanda. Mesmo uma edição grande pode ser desfeita uma vez.|这是编辑历史的估算值，不含共享音频，也不会预先占用内存。即使编辑量很大，也能撤销一步。|編集履歴の推定使用量です。共有音声は除外し、メモリは事前確保しません。大きな編集でも1回は元に戻せます。|공유 오디오를 제외한 기록의 예상 크기입니다. 메모리를 미리 예약하지 않습니다. 큰 편집도 한 번은 되돌릴 수 있습니다.|La stima copre la cronologia, escluso l’audio condiviso. La memoria viene usata solo al bisogno. Anche una modifica grande si può annullare una volta.
These limits apply to each open project. Lowering either one can drop distant steps immediately. History ends when you close the tab.|Los límites se aplican a cada proyecto abierto. Si reduces uno, puedes perder pasos lejanos de inmediato. Al cerrar la pestaña se borra el historial.|Les limites s’appliquent à chaque projet ouvert. Les réduire peut supprimer immédiatement les étapes éloignées. Fermer l’onglet efface l’historique.|Die Grenzen gelten je offenem Projekt. Kleinere Werte können entfernte Schritte sofort löschen. Beim Schließen des Tabs endet der Verlauf.|Os limites valem para cada projeto aberto. Reduzi-los pode apagar etapas distantes de imediato. Fechar a aba apaga o histórico.|限制分别应用于每个打开的项目。降低上限可能立即移除较早的步骤。关闭标签页后历史记录将清除。|上限はプロジェクトごとに適用されます。下げると離れた手順がすぐに削除される場合があります。タブを閉じると履歴は消えます。|열린 프로젝트마다 적용됩니다. 한도를 낮추면 오래된 단계가 즉시 삭제될 수 있습니다. 탭을 닫으면 기록이 사라집니다.|I limiti valgono per ogni progetto aperto. Ridurli può eliminare subito i passaggi più lontani. Chiudendo la scheda si cancella la cronologia.
Restore writing suggestions, audio devices, render options, English, the Studio theme and the default history limits. This can remove distant undo steps. This also forgets your learned style.|Restablece las sugerencias, los dispositivos de audio, las opciones de exportación, el inglés, el tema Studio y los límites del historial. Puede eliminar pasos antiguos. También se borrará el estilo aprendido.|Rétablit les suggestions, les périphériques audio, le rendu, l’anglais, le thème Studio et les limites de l’historique. Certaines anciennes étapes peuvent disparaître. Votre style appris sera également effacé.|Setzt Vorschläge, Audiogeräte, Renderoptionen und Verlaufslimits zurück und aktiviert Englisch und das Studio-Design. Ältere Schritte können verloren gehen. Auch dein erlernter Stil wird gelöscht.|Restaura sugestões, dispositivos de áudio, renderização, inglês, tema Studio e limites do histórico. Etapas antigas podem ser removidas. Seu estilo aprendido também será apagado.|将创作建议、音频设备、渲染选项和历史记录限制恢复为默认值，并切换到英语和 Studio 主题。较早的撤销步骤可能丢失。已学习的风格也会被清除。|提案、オーディオ機器、書き出し設定、履歴上限を初期化し、英語と Studio テーマに戻します。古い履歴が消える場合があります。学習したスタイルも削除されます。|작곡 제안, 오디오 장치, 렌더링과 기록 한도를 초기화하고 영어와 Studio 테마로 돌아갑니다. 이전 실행 취소 단계가 지워질 수 있습니다. 학습한 스타일도 삭제됩니다.|Ripristina suggerimenti, dispositivi audio, rendering, inglese, tema Studio e limiti della cronologia. I passaggi meno recenti potrebbero andare persi. Anche lo stile appreso verrà eliminato.
Pending proposals will be cleared. Connected agents will disconnect and edits will need approval. Full returns to its built-in model when available. Lite stays offline.|Se descartarán las propuestas pendientes y se desconectarán los agentes. Los cambios requerirán aprobación. Full usará el modelo integrado si está disponible. Lite quedará sin conexión.|Les propositions en attente seront effacées et les agents déconnectés. Les modifications devront être approuvées. Full utilisera le modèle intégré si disponible. Lite restera hors ligne.|Offene Vorschläge werden gelöscht und Agenten getrennt. Änderungen brauchen eine Bestätigung. Full nutzt das integrierte Modell, falls verfügbar. Lite bleibt offline.|As propostas pendentes serão apagadas e os agentes desconectados. Edições exigirão aprovação. Full usará o modelo integrado se disponível. Lite ficará offline.|待处理建议将清空，已连接的代理将断开，编辑需要确认。Full 将使用可用的内置模型。Lite 保持离线。|保留中の提案を消去し、エージェントを切断します。編集には承認が必要です。Full は利用可能な内蔵モデルに戻り、Lite はオフラインになります。|대기 중인 제안을 지우고 에이전트 연결을 해제합니다. 편집에는 승인이 필요합니다. Full은 가능한 경우 내장 모델로 돌아가며 Lite는 오프라인을 유지합니다.|Le proposte in sospeso verranno cancellate e gli agenti scollegati. Le modifiche richiederanno conferma. Full userà il modello integrato se disponibile. Lite resterà offline.
Your music, saved themes and installed models stay on this device.|Tu música, temas guardados y modelos instalados se conservan en este dispositivo.|Votre musique, vos thèmes enregistrés et les modèles installés restent sur cet appareil.|Deine Musik, gespeicherten Designs und installierten Modelle bleiben auf diesem Gerät.|Suas músicas, temas salvos e modelos instalados ficam neste dispositivo.|音乐、已保存的主题和已安装的模型将保留在此设备上。|音楽、保存済みテーマ、インストール済みモデルはこの端末に残ります。|음악, 저장된 테마와 설치한 모델은 이 장치에 그대로 남습니다.|La musica, i temi salvati e i modelli installati restano sul dispositivo.
Faded notes follow your phrasing. Accept adds them in one undoable edit. Drum tracks always use the kit.|Las notas tenues siguen tu fraseo. Acéptalas en un solo cambio reversible. La percusión usa la batería.|Les notes estompées suivent votre phrasé. Acceptez-les en une modification réversible. Les pistes de batterie utilisent toujours le kit.|Blasse Noten folgen deiner Phrasierung. Du kannst sie in einem Schritt übernehmen und rückgängig machen. Schlagzeugspuren nutzen immer das Kit.|As notas esmaecidas seguem seu fraseado. Aceite em uma única edição reversível. As faixas de bateria sempre usam o kit.|半透明音符跟随你的乐句。接受后可以一步撤销。鼓轨始终使用鼓组。|薄い音符はフレーズに合わせた提案です。採用後は一度で元に戻せます。ドラムトラックは常にキットを使います。|흐린 음표는 연주 흐름을 따릅니다. 한 번에 수락하고 되돌릴 수 있습니다. 드럼 트랙은 항상 키트를 사용합니다.|Le note sfumate seguono il fraseggio. Accettale in una sola modifica annullabile. Le tracce di batteria usano sempre il kit.
Ask model shares recent notes, timing and saved style statistics with your connected model.|Consultar al modelo comparte las últimas notas, el ritmo y las estadísticas de estilo guardadas con el modelo conectado.|La demande transmet les dernières notes, leur placement et les statistiques de style enregistrées au modèle connecté.|Die Anfrage teilt die letzten Noten, ihr Timing und gespeicherte Stilstatistiken mit dem verbundenen Modell.|A solicitação envia notas recentes, tempos e estatísticas de estilo salvas ao modelo conectado.|询问模型会将最近的音符、时序和已保存的风格统计数据发送给已连接的模型。|モデルに聞くと、最近の音符、タイミング、保存したスタイル統計を接続先のモデルに送信します。|모델에 물어보면 최근 음표, 타이밍 및 저장된 스타일 통계가 연결된 모델로 전송됩니다.|La richiesta condivide note recenti, tempi e statistiche di stile salvate con il modello collegato.
Open a project in a tab, then select it here. Only statistics about notes, timing and drums are saved locally. Learning again replaces your saved style.|Abre un proyecto en una pestaña y selecciónalo aquí. Solo se guardan localmente estadísticas de notas, ritmo y batería. Repetir el proceso sustituye tu estilo guardado.|Ouvrez un projet dans un onglet puis sélectionnez-le ici. Seules les statistiques des notes, du rythme et de la batterie sont enregistrées localement. Une nouvelle analyse remplace le style précédent.|Öffne ein Projekt in einem Tab und wähle es hier aus. Nur Statistiken zu Noten, Timing und Schlagzeug werden lokal gespeichert. Erneutes Lernen ersetzt den gespeicherten Stil.|Abra um projeto em uma aba e selecione-o aqui. Somente estatísticas de notas, ritmo e bateria são salvas localmente. Aprender novamente substitui o estilo salvo.|在标签页中打开项目，然后在此选择。仅在本地保存音符、时序和鼓点统计数据。再次学习会替换已保存的风格。|タブでプロジェクトを開き、ここで選択します。音符、タイミング、ドラムの統計だけを端末に保存します。再学習すると保存済みスタイルを置き換えます。|탭에서 프로젝트를 연 다음 여기에서 선택하세요. 음표, 타이밍과 드럼 통계만 로컬에 저장됩니다. 다시 학습하면 기존 스타일이 교체됩니다.|Apri un progetto in una scheda e selezionalo qui. Si salvano localmente solo le statistiche di note, tempi e batteria. Ripetendo l’operazione si sostituisce lo stile salvato.
Choose a starting point. Your current project stays open.|Elige cómo empezar. Tu proyecto actual seguirá abierto.|Choisissez un point de départ. Le projet actuel reste ouvert.|Wähle einen Ausgangspunkt. Dein aktuelles Projekt bleibt geöffnet.|Escolha um ponto de partida. Seu projeto atual continua aberto.|选择起点。当前项目会保持打开。|開始点を選びます。現在のプロジェクトは開いたままです。|시작점을 선택하세요. 현재 프로젝트는 열린 상태로 유지됩니다.|Scegli un punto di partenza. Il progetto attuale resta aperto.
Normalize peak to|Normalizar pico a|Normaliser la crête à|Spitze normalisieren auf|Normalizar pico para|峰值归一化至|ピークを正規化|피크 정규화|Normalizza picco a
No extra time|Sin tiempo extra|Sans durée supplémentaire|Ohne Ausklang|Sem tempo extra|无额外时长|延長なし|추가 시간 없음|Nessun tempo extra
second|segundo|seconde|Sekunde|segundo|秒|秒|초|secondo
seconds|segundos|secondes|Sekunden|segundos|秒|秒|초|secondi
out|salidas|sorties|Ausgänge|saídas|输出|出力|출력|uscite
audio in|entradas de audio|entrées audio|Audioeingänge|entradas de áudio|音频输入|音声入力|오디오 입력|ingressi audio
MIDI in|entradas MIDI|entrées MIDI|MIDI-Eingänge|entradas MIDI|MIDI 输入|MIDI 入力|MIDI 입력|ingressi MIDI
bar|compás|mesure|Takt|compasso|小节|小節|마디|battuta
bars|compases|mesures|Takte|compassos|小节|小節|마디|battute
beat|pulso|temps|Schlag|tempo|拍|拍|박|movimento
beats|pulsos|temps|Schläge|tempos|拍|拍|박|movimenti
Dorian|Dórico|Dorien|Dorisch|Dórico|多利亚|ドリアン|도리안|Dorico
Phrygian|Frigio|Phrygien|Phrygisch|Frígio|弗里吉亚|フリジアン|프리지안|Frigio
Lydian|Lidio|Lydien|Lydisch|Lídio|利底亚|リディアン|리디안|Lidio
Mixolydian|Mixolidio|Mixolydien|Mixolydisch|Mixolídio|混合利底亚|ミクソリディアン|믹솔리디안|Misolidio
Locrian|Locrio|Locrien|Lokrisch|Lócrio|洛克里亚|ロクリアン|로크리안|Locrio
Floating point keeps extra headroom.|La coma flotante conserva más margen de nivel.|La virgule flottante garde une marge supplémentaire.|Gleitkomma bietet mehr Aussteuerungsreserve.|O ponto flutuante preserva uma margem extra.|浮点格式保留更多电平余量。|浮動小数点は余裕のある音量幅を維持します。|부동 소수점은 추가 헤드룸을 유지합니다.|La virgola mobile mantiene un margine extra.
Dither is off.|El dither está desactivado.|Le dithering est désactivé.|Dither ist aus.|O dither está desativado.|抖动已关闭。|ディザはオフです。|디더가 꺼져 있습니다.|Il dither è disattivato.
Dither adds very quiet noise to smooth the last bit of a final export.|El dither añade ruido muy leve para suavizar el último bit de la exportación final.|Le dithering ajoute un bruit très faible pour lisser le dernier bit de l’export final.|Dither fügt sehr leises Rauschen hinzu, um das letzte Bit des finalen Exports zu glätten.|O dither adiciona um ruído muito baixo para suavizar o último bit na exportação final.|抖动会加入极低的噪声，使最终导出的最低位更平滑。|ディザは微小なノイズを加えて最終書き出しの最下位ビットを滑らかにします。|디더는 아주 작은 잡음을 더해 최종 출력의 마지막 비트를 부드럽게 합니다.|Il dither aggiunge un rumore molto basso per rendere più uniforme l’ultimo bit dell’esportazione finale.
Use it only once.|Úsalo una sola vez.|Ne l’appliquez qu’une fois.|Nur einmal anwenden.|Use apenas uma vez.|只使用一次。|一度だけ適用してください。|한 번만 사용하세요.|Usalo una sola volta.
The tail leaves room for echoes and reverb.|La cola deja tiempo para el eco y la reverberación.|La fin laisse de la place aux échos et à la réverbération.|Der Ausklang lässt Zeit für Echo und Hall.|A cauda deixa espaço para ecos e reverberação.|尾音为回声和混响留出时间。|余韻の時間を加えるとエコーや残響を残せます。|잔향 시간은 에코와 리버브가 사라질 여유를 줍니다.|La coda lascia spazio a eco e riverbero.
Tips on|Consejos sí|Conseils actifs|Tipps an|Dicas ativas|提示开启|ヒント表示|팁 켜짐|Consigli attivi
Tips off|Consejos no|Conseils inactifs|Tipps aus|Dicas inativas|提示关闭|ヒント非表示|팁 꺼짐|Consigli spenti
Show inline tips in Theory aids across projects|Mostrar consejos teóricos en todos los proyectos|Afficher les conseils de théorie dans tous les projets|Musiktipps in allen Projekten zeigen|Mostrar dicas de teoria em todos os projetos|在所有项目中显示乐理提示|全プロジェクトで楽理のヒントを表示|모든 프로젝트에서 음악 이론 팁 표시|Mostra i consigli di teoria in tutti i progetti
Detect devices requests microphone access to show device names.|Detectar dispositivos solicita acceso al micrófono para mostrar los nombres.|La détection demande l’accès au micro pour afficher les noms des appareils.|Die Gerätesuche benötigt Mikrofonzugriff, um die Namen anzuzeigen.|Detectar dispositivos solicita acesso ao microfone para exibir os nomes.|检测设备将请求麦克风权限以显示设备名称。|デバイス名の表示にはマイクの許可が必要です。|장치 이름을 표시하려면 마이크 접근 권한이 필요합니다.|Il rilevamento richiede accesso al microfono per mostrare i nomi.
Guided lesson|Lección guiada|Leçon guidée|Geführte Lektion|Aula guiada|引导教程|ガイド付きレッスン|가이드 레슨|Lezione guidata
End lesson|Terminar lección|Terminer la leçon|Lektion beenden|Encerrar aula|结束教程|レッスン終了|레슨 종료|Termina lezione
What would you like to learn?|¿Qué te gustaría aprender?|Que souhaitez-vous apprendre ?|Was möchtest du lernen?|O que você gostaria de aprender?|想学什么？|何を学びたいですか？|무엇을 배우고 싶나요?|Che cosa vorresti imparare?
Practice on a copy in a new tab. The pointer stays inside CURE8. You choose when to advance and whether to save.|Practica con una copia en otra pestaña. El cursor permanece en CURE8. Tú decides cuándo avanzar y si guardar.|Exercez-vous sur une copie dans un nouvel onglet. Le pointeur reste dans CURE8. Vous choisissez quand avancer et si vous souhaitez enregistrer.|Übe in einem neuen Tab mit einer Kopie. Der Zeiger bleibt in CURE8. Du bestimmst das Tempo und ob du speichern möchtest.|Pratique em uma cópia em nova aba. O ponteiro fica dentro do CURE8. Você decide quando avançar e se quer salvar.|在新标签页中的副本上练习。指针只在 CURE8 内移动。由你决定何时继续以及是否保存。|新しいタブのコピーで練習します。ポインタは CURE8 内だけを動きます。次に進むタイミングと保存の有無は自分で選べます。|새 탭의 사본에서 연습하세요. 포인터는 CURE8 안에서만 움직입니다. 다음 단계와 저장 여부를 직접 결정하세요.|Fai pratica su una copia in una nuova scheda. Il puntatore resta in CURE8. Scegli quando proseguire e se salvare.
Return to the practice copy to continue.|Vuelve a la copia de práctica para continuar.|Revenez à la copie d’exercice pour continuer.|Wechsle zum Fortfahren zur Übungskopie.|Volte à cópia de prática para continuar.|返回练习副本以继续。|練習用コピーに戻って続けてください。|연습용 사본으로 돌아가 계속하세요.|Torna alla copia di prova per continuare.
Your original project is unchanged. Save this copy or keep exploring.|El proyecto original sigue intacto. Guarda esta copia o sigue explorando.|Votre projet d’origine est intact. Enregistrez cette copie ou continuez à explorer.|Dein Original bleibt unverändert. Speichere die Kopie oder probiere weiter aus.|Seu projeto original continua intacto. Salve esta cópia ou continue explorando.|原始项目未更改。保存此副本或继续探索。|元のプロジェクトはそのままです。このコピーを保存するか、続けて試しましょう。|원본 프로젝트는 그대로입니다. 사본을 저장하거나 계속 연습하세요.|Il progetto originale è intatto. Salva questa copia o continua a sperimentare.
Write a melody|Crear una melodía|Écrire une mélodie|Melodie schreiben|Criar melodia|写旋律|メロディーを作る|멜로디 작성|Scrivi una melodia
Build a harmony|Crear una armonía|Créer une harmonie|Harmonie aufbauen|Criar harmonia|编写和声|ハーモニーを作る|화성 만들기|Crea un’armonia
Program drums|Programar batería|Programmer la batterie|Drums programmieren|Programar bateria|编写鼓点|ドラムを打ち込む|드럼 프로그래밍|Programma la batteria
Balance a mix|Equilibrar una mezcla|Équilibrer un mix|Mix ausbalancieren|Equilibrar o mix|平衡混音|ミックスを整える|믹스 균형 조절|Bilancia un mix
Read a score|Leer una partitura|Lire une partition|Noten lesen|Ler partitura|读谱|楽譜を読む|악보 읽기|Leggi uno spartito
A four-note question and a short answer.|Una pregunta de cuatro notas y una respuesta breve.|Une question de quatre notes et une réponse courte.|Eine Frage aus vier Noten und eine kurze Antwort.|Uma pergunta de quatro notas e uma resposta curta.|四个音符的问句和简短的答句。|4音の問いかけと短い答え。|네 음으로 묻고 짧게 답합니다.|Una domanda di quattro note e una breve risposta.
Hear the difference between a melody and stacked thirds.|Escucha la diferencia entre una melodía y terceras superpuestas.|Écoutez la différence entre une mélodie et des tierces superposées.|Höre den Unterschied zwischen einer Melodie und geschichteten Terzen.|Ouça a diferença entre uma melodia e terças sobrepostas.|听听旋律与叠置三度音程的区别。|メロディーと3度を重ねた響きを聴き比べます。|멜로디와 3도를 쌓은 화음을 비교해 보세요.|Ascolta la differenza tra una melodia e terze sovrapposte.
Layer a kick, snare and offbeat hat.|Combina bombo, caja y charles a contratiempo.|Superposez grosse caisse, caisse claire et charleston à contretemps.|Kombiniere Kick, Snare und Hi-Hat auf den Offbeats.|Sobreponha bumbo, caixa e chimbal no contratempo.|叠加底鼓、军鼓和反拍踩镲。|キック、スネア、裏拍のハイハットを重ねます。|킥, 스네어, 엇박 하이햇을 겹쳐 보세요.|Sovrapponi cassa, rullante e charleston in levare.
Start with a quiet bass pulse.|Empieza con un pulso suave de bajo.|Commencez par une pulsation de basse discrète.|Beginne mit einem leisen Basspuls.|Comece com um pulso suave de baixo.|从轻柔的贝斯节奏开始。|小さなベースの拍から始めます。|작은 베이스 박동으로 시작하세요.|Inizia con una pulsazione di basso leggera.
Follow one phrase between piano roll and score.|Sigue una frase en el piano roll y la partitura.|Suivez une phrase dans le piano roll et la partition.|Verfolge eine Phrase in Pianorolle und Notenansicht.|Acompanhe uma frase no piano roll e na partitura.|在钢琴卷帘和乐谱之间对照同一乐句。|同じフレーズをピアノロールと楽譜で確認します。|피아노 롤과 악보에서 같은 악구를 확인하세요.|Segui la stessa frase nel piano roll e nello spartito.
Look at the gaps between notes. Drag one note up and watch how the shape changes.|Fíjate en los espacios entre las notas. Arrastra una hacia arriba y observa cómo cambia el dibujo.|Observe les écarts entre les notes. Fais glisser une note vers le haut et regarde le dessin changer.|Achte auf die Abstände zwischen den Noten. Ziehe eine Note nach oben und beobachte die Veränderung.|Observe os espaços entre as notas. Arraste uma nota para cima e veja como o desenho muda.|观察音符之间的间隔。向上拖动一个音符，看看旋律线如何变化。|音符の間隔に注目し、1つの音符を上にドラッグして形の変化を見てみましょう。|음표 사이의 간격을 살펴보세요. 한 음을 위로 드래그해 모양이 어떻게 바뀌는지 확인하세요.|Osserva le distanze tra le note. Trascina una nota in alto e guarda come cambia la forma.
Check which notes fit your key. Turn on Scale lock if you want help staying in key.|Comprueba qué notas encajan con tu tonalidad. Activa el bloqueo de escala para no salirte de ella.|Repère les notes de ta tonalité. Active le verrouillage de gamme pour y rester.|Prüfe, welche Noten zur Tonart passen. Die Skalensperre hilft dir, in der Tonart zu bleiben.|Confira quais notas combinam com o tom. Ative a trava de escala para manter as notas no tom.|查看哪些音符符合当前调性。打开音阶锁定，避免偏离。|キーに合う音符を確認しましょう。スケールロックをオンにするとキーから外れません。|조성에 맞는 음을 확인하세요. 음계 잠금을 켜면 조성에 맞는 음만 사용할 수 있어요.|Controlla quali note rientrano nella tonalità. Attiva il blocco della scala per restare in tonalità.
Each stack starts together. Move just the top note to change the color.|Cada grupo de notas suena a la vez. Mueve solo la nota superior para cambiar el color.|Les notes superposées démarrent ensemble. Déplace uniquement la plus aiguë pour changer la couleur.|Die Noten eines Stapels beginnen gleichzeitig. Verschiebe nur die oberste Note, um die Klangfarbe zu ändern.|Cada grupo de notas começa junto. Mova só a nota de cima para mudar a cor do acorde.|每组叠放的音符同时发声。只移动最高音，听听色彩的变化。|縦に重なった音符は同時に鳴ります。一番上の音だけを動かして響きを変えてみましょう。|겹친 음은 동시에 시작합니다. 맨 위의 음만 옮겨 색채를 바꿔 보세요.|Le note sovrapposte iniziano insieme. Sposta solo la nota più alta per cambiare colore.
Read those stacks as chords on the staff. Try moving one pitch by a scale step.|Lee los grupos como acordes en el pentagrama. Prueba a mover una nota un grado de la escala.|Lis les notes superposées comme des accords sur la portée. Déplace une note d’un degré de la gamme.|Lies diese Notenstapel als Akkorde im Notensystem. Verschiebe eine Note um eine Tonleiterstufe.|Leia os grupos como acordes na pauta. Tente mover uma nota por um grau da escala.|在五线谱上将这些叠放的音符读作和弦。试着把一个音移动一个音级。|重なった音符を五線譜の和音として読み、1音を音階の隣の音に動かしてみましょう。|오선보에서 겹친 음을 화음으로 읽어 보세요. 한 음을 음계에서 한 단계 옮겨 보세요.|Leggi le note sovrapposte come accordi sul pentagramma. Prova a spostare una nota di un grado della scala.
The lowest row is the kick. The snare answers on beats two and four.|En la fila inferior está el bombo. La caja responde en los tiempos dos y cuatro.|La ligne du bas correspond à la grosse caisse. La caisse claire répond sur les temps deux et quatre.|Ganz unten liegt die Kick. Die Snare antwortet auf den Zählzeiten zwei und vier.|A linha inferior é o bumbo. A caixa responde nos tempos dois e quatro.|最下面一行是底鼓。军鼓在第二拍和第四拍回应。|一番下の行がキックです。2拍目と4拍目にスネアが応えます。|맨 아래 줄이 킥입니다. 두 번째와 네 번째 박에 스네어가 응답합니다.|La riga in basso è la cassa. Il rullante risponde sul secondo e sul quarto movimento.
Balance the new rhythm against your original tracks with the drum fader.|Usa el fader de batería para equilibrar el nuevo ritmo con tus pistas originales.|Ajuste le fader de batterie pour équilibrer le nouveau rythme avec les pistes d’origine.|Stimme den neuen Rhythmus mit dem Drum-Fader auf deine ursprünglichen Spuren ab.|Use o fader da bateria para equilibrar o novo ritmo com as faixas originais.|用鼓组推子平衡新节奏和原有音轨的音量。|ドラムのフェーダーで新しいリズムと元のトラックの音量バランスを取りましょう。|드럼 페이더로 새 리듬과 원래 트랙의 음량 균형을 맞춰 보세요.|Usa il fader della batteria per bilanciare il nuovo ritmo con le tracce originali.
Raise the new bass slowly. Leave space for the loudest part of the song.|Sube poco a poco el nuevo bajo. Deja margen para la parte más fuerte del tema.|Monte doucement la nouvelle basse. Garde de la marge pour le passage le plus fort.|Hebe den neuen Bass langsam an. Lass Platz für die lauteste Stelle im Song.|Aumente o novo baixo aos poucos. Deixe margem para a parte mais alta da música.|慢慢调高新贝斯的音量。为歌曲中最响的部分留出余量。|新しいベースの音量を少しずつ上げ、曲で一番大きな音が入る余裕を残しましょう。|새 베이스의 음량을 천천히 올리세요. 가장 큰 소리가 나는 부분을 위해 여유를 두세요.|Alza gradualmente il nuovo basso. Lascia margine per la parte più forte del brano.
Try the low-pass filter. Lowering the cutoff takes brightness out of the bass.|Prueba el filtro de paso bajo. Al bajar la frecuencia de corte, el bajo pierde brillo.|Essaie le filtre passe-bas. Abaisser la fréquence de coupure atténue la brillance de la basse.|Probiere den Tiefpass aus. Eine niedrigere Grenzfrequenz macht den Bass dunkler.|Teste o filtro passa-baixas. Reduzir a frequência de corte tira o brilho do baixo.|试试低通滤波器。降低截止频率会使贝斯音色变暗。|ローパスフィルターを試しましょう。カットオフを下げるとベースの明るさが抑えられます。|저역 통과 필터를 써 보세요. 차단 주파수를 낮추면 베이스의 밝은 느낌이 줄어듭니다.|Prova il filtro passa-basso. Abbassare la frequenza di taglio rende il basso meno brillante.
Choose a note length. Place a note on the staff to hear how the phrase changes.|Elige una duración. Coloca una nota en el pentagrama para oír cómo cambia la frase.|Choisis une durée. Place une note sur la portée pour entendre la phrase changer.|Wähle eine Notenlänge. Setze eine Note ins Notensystem und höre, wie sich die Phrase ändert.|Escolha uma duração. Coloque uma nota na pauta para ouvir como a frase muda.|选择音符时值。在五线谱上添加音符，听听乐句如何变化。|音符の長さを選び、五線譜に音符を置いてフレーズの変化を聴いてみましょう。|음표 길이를 선택하세요. 오선보에 음표를 놓고 악구가 어떻게 바뀌는지 들어 보세요.|Scegli una durata. Inserisci una nota sul pentagramma per sentire come cambia la frase.
The staff and the piano roll edit the same MIDI. Move a note here and switch back to Score.|El pentagrama y el piano roll editan el mismo MIDI. Mueve una nota aquí y vuelve a la partitura.|La portée et le piano roll modifient le même MIDI. Déplace une note ici et reviens à la partition.|Notensystem und Pianorolle bearbeiten dieselben MIDI-Daten. Verschiebe hier eine Note und wechsle zurück zur Partitur.|A pauta e o piano roll editam o mesmo MIDI. Mova uma nota aqui e volte à partitura.|五线谱和钢琴卷帘编辑的是同一份 MIDI。在这里移动音符后切回乐谱。|五線譜とピアノロールでは同じ MIDI を編集できます。ここで音符を移動して楽譜に戻ってみましょう。|오선보와 피아노 롤은 같은 MIDI를 편집합니다. 여기서 음을 옮긴 뒤 악보로 돌아가 보세요.|Pentagramma e piano roll modificano gli stessi dati MIDI. Sposta qui una nota e torna allo spartito.
Choosing a lesson|Eligiendo lección|Choix de la leçon|Lektion wird ausgewählt|Escolhendo aula|正在选择课程|レッスンを選択中|레슨 선택 중|Scelta della lezione
Describe what you want to learn first.|Primero describe qué quieres aprender.|Décris d’abord ce que tu veux apprendre.|Beschreibe zuerst, was du lernen möchtest.|Primeiro diga o que você quer aprender.|请先说明想学习的内容。|まず学びたい内容を入力してください。|먼저 배우고 싶은 내용을 설명하세요.|Prima descrivi cosa vuoi imparare.
Start again to confirm the practice copy.|Vuelve a iniciar para confirmar la copia de práctica.|Relance la leçon pour confirmer la copie d’entraînement.|Starte erneut, um die Übungskopie zu bestätigen.|Comece de novo para confirmar a cópia de prática.|请重新开始以确认练习副本。|もう一度開始して練習用コピーを確定してください。|다시 시작해 연습용 사본을 확인하세요.|Ricomincia per confermare la copia di esercitazione.
`
