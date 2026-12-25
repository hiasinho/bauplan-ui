# Only the waveform and the demonstration form need new HTML. Everything else is composed.
module Timbre
  TRACK = {record: {title: :text, artist: :text, cover: :src, duration: :text}}
  register :waveform, kind: :control, required: {duration: :text} do |n|
      div(class:'tmb-position') do
        div(class:'tmb-wave') do
          rng = Random.new(22)
          svg(viewBox:'0 0 360 44', preserveAspectRatio:'none', aria_hidden:'true') do |s|
            90.times do |i|
              h = 4+(rng.rand(10..40)*(0.65+0.35*Math.sin(0.39*i))).round
              s.rect(x:4*i, y:(44-h)/2, width:2.65, height:h, rx:1.35, fill:i < 34 ? 'var(--signal)' : 'var(--edge)')
            end
          end
          input(type:'range', min:0, max:1000, value:375, aria_label:'Playback position')
        end
        div { span { plain '1:24' }; span { plain n[:duration] } }
      end
  end

  compose :player, kind: :group, required: {track: TRACK} do |n|
    t = n[:track]
    controls = %w[shuffle skip-back play skip-forward repeat-2].zip(['Shuffle','Previous track','Play','Next track','Repeat']).map do |icon,label|
      action = {ui:'button', icon:icon, icon_only:true, label:label,
        variant:icon == 'play' ? 'solid' : 'ghost', data:{cmd:icon}}
      action[:pressed] = false if %w[shuffle repeat-2].include?(icon)
      action
    end
    {ui:'card', data:{example:'player'},
     media:{ui:'artwork',src:t[:cover],alt:'',label:'Now playing',icon:'audio-lines'},
     children:[
       {ui:'split',data:{example:'now'},children:[
         {ui:'stack',gap:'xs',children:[{ui:'text',role:'title',text:t[:title]},{ui:'text',role:'muted',text:t[:artist]}]},
         {ui:'button',icon:'heart',icon_only:true,label:'Like track',variant:'ghost',pressed:false,data:{cmd:'like'}}]},
       {ui:'waveform',duration:t[:duration]},
       {ui:'cluster',justify:'between',gap:'xs',data:{example:'transport'},children:controls}
     ]}
  end

  compose :queue, kind: :group, required: {tracks: {list: TRACK}} do |n|
    {ui:'card', data:{example:'queue'}, title:'Up next', actions:[
      {ui:'button',label:'View queue',icon:'list-music',icon_only:true,variant:'ghost',size:'sm',data:{cmd:'queue'}}],
      children:n[:tracks].each_with_index.map { |t,i|
        {ui:'media_row',src:t[:cover],label:t[:title],detail:t[:artist],meta:t[:duration],data:{track:(i+1).to_s}}
      }}
  end

  compose :export_panel, kind: :group, required: {title: :text},
    required_slots: {fields: [:control], actions: [:action]} do |props|
    {ui:'card', title:props[:title], data:{example:'export'},
      children: [*props[:fields], *props[:actions]]}
  end

  register :inline_form, kind: :layout, required: {fields: ACTIONS} do |n|
    form { nodes(n[:fields]) }
  end

  compose :share, kind: :group, slots: {people: [:content]} do |n|
    {ui:'card',title:'Share project',data:{example:'share'}, children:[
      {ui:'inline_form',fields:[
        {ui:'field',label:'Email address', required:true, hidden_label:true, placeholder:'Email address', type:'email', name:'invite', icon:'mail'},
        {ui:'button',label:'Invite', type:'submit', variant:'primary'}]},
      {ui:'stack',gap:'lg',children:n.fetch(:people,[])}],
      footer_align:'between',footer:[
        {ui:'button',label:'Copy link',icon:'link',size:'sm',variant:'ghost',data:{cmd:'copy-link'}},
        {ui:'select',label:'Link access',hidden_label:true,options:{'restricted'=>'Only invited','public'=>'Anyone with link'},data:{cmd:'access'}}]}
  end
end

module Studio
  extend self
  TRACKS = [
    {title:'Golden Hour',artist:'Mira Sol',cover:'/art/sunset.webp',duration:'3:44'},
    {title:'Blue Meridian',artist:'Kaito Sato',cover:'/art/ocean.webp',duration:'4:12'},
    {title:'Afterimage',artist:'Nova Lane',cover:'/art/violet.webp',duration:'3:28'}
  ]
  def btn(label, cmd, icon = nil, **props)
    {ui:'button',label:label,data:{cmd:cmd},**(icon ? {icon:icon} : {}),**props}
  end
  def txt(text, role='body') = {ui:'text',text:text,role:role}
  def person(who, label, role)
    {ui:'person',label:label,src:"/people/#{who}.jpg",detail:"#{who}@studio.fm", actions:[
      {ui:'select',label:"Role for #{label}",hidden_label:true, options:{edit:'Can edit',view:'Can view',remove:'Remove'}, value:role, data:{cmd:'role'}}]}
  end
  def metric(period='week')
    value,delta,labels,points = {
      'week'=>['128,430','18.6%',%w[Mon Tue Wed Thu Fri Sat Sun],[21,26,22,34,32,49,56,48,53,39,42,38,51,62,70,67,81,76,80,61,57,65,66,79,91,86,99]],
      'month'=>['486,208','12.4%', ['Jun 1','Jun 7','Jun 14','Jun 21','Jun 30'], [15,28,30,18,26,19,33,27,42,54,49,64,52,48,43,33,44,55,67,71,79,70,74,89,85,91]],
      'year'=>['5,240,907','23.1%',%w[Jan Mar May Jul Sep Nov Dec],[22,30,28,46,54,39,60,78,72,97,81,110]]
    }.fetch(period)
    {ui:'metric',title:'Total streams',value:value,delta:delta,points:points,labels:labels,
      actions:[{ui:'select',label:'Reporting period',hidden_label:true,options:{week:'Last 7 days',month:'Last 30 days',year:'Last year'},value:period,data:{cmd:'period'}}]}
  end
  def share
    {ui:'share',people:[person('maya','Maya Chen','edit'),person('felix','Felix Hart','edit'),person('june','June Park','view')]}
  end
  def export
    {ui:'export_panel',title:'Export audio',fields:[
      {ui:'segments',label:'File format',name:'format',options:{wav:'WAV',aiff:'AIFF',raw:'RAW'},value:'wav'},
      {ui:'select',label:'Sample rate',options:{'44100'=>'44.1 kHz','48000'=>'48 kHz','96000'=>'96 kHz'}},
      {ui:'switch',label:'Normalize volume', checked:true}],
      actions:[btn('Export track','export','download',variant:'solid',full:true)
    ]}
  end
  def preferences
    {ui:'card',title:'Playback',data:{example:'playback'},children:[
      {ui:'switch',label:'Autoplay',hint:'Play the next track automatically',checked:true,data:{cmd:'autoplay'}},
      {ui:'switch',label:'Repeat track',hint:'Loop the current track',data:{cmd:'repeat'}},
      {ui:'switch',label:'Shuffle',hint:'Randomize the queue',checked:false,data:{cmd:'shuffle-setting'}}]}
  end
  def gallery
    {ui:'grid',columns:3, gap:'lg',data:{example:'gallery'}, children:[
      [{ui:'player',track:TRACKS.first},{ui:'queue',tracks:TRACKS.drop(1)}],
      [metric,export],[share,preferences]
    ].map { |nodes| {ui:'stack',gap:'lg',children:nodes} }}
  end
  def catalog
    {ui:'index',title:'Track library',description:'Studio masters and release status',headers:['Track','Status','Duration','Streams','Action'],
      actions:[{ui:'field',label:'Filter tracks',type:'search',hidden_label:true,placeholder:'Find a track',icon:'search',data:{cmd:'filter'}}],
      rows: TRACKS.each_with_index.map { |t,i| [{ui:'person',label:t[:title],detail:t[:artist],src:t[:cover]},
        {ui:'badge',label:%w[Published Scheduled Draft][i],tone:%w[positive warning neutral][i],dot:true},
        txt(t[:duration]),txt(['84,315','44,115','—'][i]),btn('Play',"track-#{i}",'play',size:'sm')] }}
  end
  def settings
    {ui:'settings',title:'Workspace settings',description:'Changes stay in this demo.', groups:[
      {ui:'card',title:'Profile',children:[{ui:'field',label:'Display name',value:'Maya Chen',name:'display_name',required:true},
        {ui:'field',type:'email',label:'Email',value:'maya@studio.fm',name:'email',required:true}],footer:[btn('Reset','reset-profile',nil,type:'reset',variant:'ghost'),btn('Save changes','save-profile',nil,type:'submit',variant:'primary')]},
      {ui:'card',title:'Notifications',children:[{ui:'switch',label:'New comments',hint:'When someone comments on your projects',checked:true},
        {ui:'switch',label:'Weekly report',hint:'Every Monday morning'}]},
      {ui:'card',title:'Project defaults',children:[{ui:'select',label:'Visibility', options:{private:'Only invited people',anyone:'Anyone with link'}},
        {ui:'checkbox',label:'Allow downloads',checked:true}]}]}
  end
end
