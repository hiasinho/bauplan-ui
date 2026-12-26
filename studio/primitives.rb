# frozen_string_literal: true
module Studio
  def self.primitives
    {
      "Buttons" => [
        {ui:"button", label:"Publish", icon:"upload", variant:"primary"},
        {ui:"button", label:"New project", icon:"plus", variant:"solid"},
        {ui:"button", label:"Export", trailing:"chevron-down"},
        {ui:"button", label:"Cancel", variant:"ghost"},
        {ui:"button", label:"Remove", variant:"danger", icon:"trash"}
      ],
      "Sizes & states" => [
        *%w[sm md lg].map { |s| {ui:"button", label:"Add", icon:"plus", size:s} },
        {ui:"button", label:"Save", icon:"bookmark", icon_only:true},
        {ui:"button", label:"Syncing", loading:true},
        {ui:"button", label:"Publish", variant:"primary", disabled:true}
      ],
      "Badges" => %w[neutral positive accent warning danger].zip(["Draft","Approved","On site","In review","Rejected"]).map { |t,l| {ui:"badge", label:l, tone:t, dot:true} },
      "Avatars" => %w[sm md lg].map { |s| {ui:"avatar", label:"Mira Vale", size:s, tone:"accent"} } + [{ui:"avatar",label:"Leo Kim",tone:"positive"}],
      "Fields" => [
        {ui:"field", label:"Find a project", type:"search", placeholder:"Name or place", icon:"search"},
        {ui:"field", label:"Project URL", value:"studio.example/", error:"Enter a full URL.", type:"url"},
        {ui:"select", label:"Access", options:{"view"=>"Can view","edit"=>"Can edit"}}
      ],
      "Selection" => [
        {ui:"checkbox", label:"Select all", checked:true},
        {ui:"checkbox", label:"Include hidden layers"},
        {ui:"switch", label:"Sync drawings", checked:true},
        {ui:"switch", label:"Offline mode"}
      ]
    }
  end
end
