# frozen_string_literal: true

# The whole screen as BauplanUI trees. One tree, so the preferences form can be
# re-rendered on its own for a Turbo Stream morph.
module MembershipScreen
  def screen_node
    {ui: :page, width: :wide, padding: :lg,
     header: [{ui: :page_header, title: "Studio settings", description: current_member.studio.name}],
     main: [*flash_nodes, {ui: :columns, ratio: "1:1", gap: :lg, first: [preferences_node], second: [team_node]}]}
  end

  # A streamed re-render answers autosave, so it leaves out the button autosave removes.
  def preferences_node(autosaving: false)
    member = current_member
    {ui: :form, url: "/preferences", method: :patch, id: "preferences", data: {"preserve-draft" => "true"}, children: [
      # Tells the next save that there are errors on screen to clear.
      *([{ui: :hidden_field, name: "correcting", value: "1"}] if member.errors.any?),
      {ui: :card, title: "Your preferences", description: "Signed in as #{member.email}", children: [
        {ui: :input, id: "member_name", name: "member[name]", label: "Name", value: member.name, required: true,
         autocomplete: "name", **error_for(member, :name)},
        choice("timezone", "Time zone", Member::TIMEZONES, hint: "Used for due dates and digests."),
        {ui: :separator},
        toggle(:switch, "email_updates", "Email me about project activity"),
        {ui: :conditional, source: "member_email_updates", checked: true, legend: "Email details", children: [
          choice("digest", "How often", Member::DIGESTS),
          {ui: :conditional, source: "member_digest", equals: "weekly", children: [
            choice("digest_day", "Send on", Member::DAYS)
          ]},
          toggle(:checkbox, "mentions_only", "Only when someone mentions me")
        ]},
        {ui: :split, align: :center, gap: :md, children: [
          {ui: :cluster, id: "save-status", gap: :sm, aria: {"live" => "polite", "atomic" => "true"},
           children: save_status(@save_state)},
          # How the form is sent without JavaScript. Autosave removes it, so its streams omit it.
          *([{ui: :button, id: "preferences-save", type: :submit, variant: :primary, label: "Save preferences"}] unless autosaving)
        ]}
      ]}
    ]}
  end

  def save_status(state)
    badge = ->(label, tone, icon) { {ui: :badge, label: label, tone: tone, icon: icon} }
    note = ->(text) { {ui: :text, text: text, role: :muted} }
    case state
    when "ready" then [note.("Changes save as you make them.")]
    when "saving" then [badge.("Saving…", :neutral, "loader-circle")]
    when "saved" then [badge.("Saved", :positive, "check")]
    when "invalid" then [badge.("Not saved", :danger, "circle-exclamation-point"), note.("Check the highlighted field.")]
    when "failed"
      [badge.("Not saved", :danger, "circle-exclamation-point"), note.("We couldn’t reach the studio."),
       {ui: :button, type: :submit, form: "preferences", size: :sm, icon: "refresh-cw", label: "Try again"}]
    else [note.("Save to apply your changes.")]
    end
  end

  def team_node
    members = current_member.studio.members.to_a
    note = "Only owners can change roles or remove people." unless current_member.owner?
    {ui: :card, title: "Team", description: "#{members.size} #{'person'.pluralize(members.size)}", children: [
      *capacity_summary,
      *([{ui: :text, text: note, role: :muted}] if note),
      {ui: :stack, gap: :lg, dividers: true, children: members.map { |member| member_node(member) }}
    ]}
  end

  def current_member_node = member_node(current_member)

  private

  def member_node(member)
    you = member == current_member
    {ui: :stack, id: "member-#{member.id}", gap: :sm, children: [
      # Text nodes wrap; names and addresses are never cut off on a phone.
      {ui: :cluster, gap: :xs, children: [
        {ui: :avatar, label: member.name, size: :sm},
        {ui: :badge, label: Member::ROLES.fetch(member.role)},
        {ui: :badge, label: member.invited? ? "Invited" : "Active", tone: member.invited? ? :warning : :positive, dot: true},
        *([{ui: :badge, label: "You", tone: :accent}] if you)
      ]},
      {ui: :stack, gap: :none, children: [
        {ui: :text, text: member.name, role: :heading},
        {ui: :text, text: member.email, role: :muted}
      ]},
      *(manage_node(member) if current_member.manages?(member))
    ]}
  end

  def manage_node(member)
    first = member.name.split.first
    removal = member.invited? ? "Cancel invitation" : "Remove from studio"
    warning = member.invited? ? "The invitation link stops working." : "#{first} loses access right away."
    [{ui: :collapsible, id: "manage-#{member.id}", label: "Manage #{first}", children: [
      {ui: :form, url: "/members/#{member.id}", method: :patch, children: [
        {ui: :native_select, id: "role-#{member.id}", name: "role", label: "Role for #{first}", value: member.role,
         options: options(Member::ROLES)},
        {ui: :cluster, children: [{ui: :button, type: :submit, variant: :solid, label: "Update role"}]}
      ]},
      # The disclosure is the confirmation step, so it holds with or without JavaScript.
      {ui: :collapsible, id: "remove-#{member.id}", label: "#{removal}…", children: [
        {ui: :form, url: "/members/#{member.id}", method: :delete, children: [
          {ui: :text, text: warning},
          {ui: :cluster, children: [{ui: :button, type: :submit, variant: :danger,
                                     label: member.invited? ? "Cancel #{first}’s invitation" : "Remove #{first}"}]}
        ]}
      ]}
    ]}]
  end

  def flash_nodes
    {notice: :positive, alert: :danger}.filter_map do |key, tone|
      {ui: :alert, title: flash[key], tone: tone} if flash[key]
    end
  end

  def choice(attribute, label, choices, **extra)
    {ui: :native_select, id: "member_#{attribute}", name: "member[#{attribute}]", label: label,
     value: current_member[attribute], options: options(choices), **extra, **error_for(current_member, attribute)}
  end

  def toggle(ui, attribute, label)
    {ui: ui, id: "member_#{attribute}", name: "member[#{attribute}]", label: label, value: "1", unchecked: "0",
     checked: current_member[attribute]}
  end

  def options(choices) = choices.map { |value, label| {value: value, label: label} }

  def error_for(record, attribute)
    messages = record.errors.full_messages_for(attribute)
    messages.empty? ? {} : {error: messages.to_sentence}
  end
end
