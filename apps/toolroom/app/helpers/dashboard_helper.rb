# frozen_string_literal: true

module DashboardHelper
  # The state of the desk in one sentence, so nobody has to count rows.
  def dashboard_summary
    return "Set up the library to start lending." unless dashboard_ready?

    [
      @overdue_count.zero? ? "Nothing overdue" : "#{@overdue_count} overdue",
      "#{@due_today_count} due today",
      "#{@repair_count} in repair"
    ].join(", ") + "."
  end

  def dashboard_ready?
    @has_tools && @has_members
  end

  def dashboard_actions
    return [] unless dashboard_ready?

    [
      ({ui: :button, label: "Due today (#{@due_today_count})", href: loans_path(view: "today")} if @due_today_count.positive?),
      {ui: :button, label: "Check out a tool", variant: :primary, href: new_loan_path}
    ].compact
  end

  def dashboard_children
    return [dashboard_setup] unless dashboard_ready?

    # Loans get the full width: squeezed beside another column, the table would
    # hide its Return links behind a sideways scroll.
    sections = @open_count.zero? ? [dashboard_nothing_out] : [dashboard_return_search, *dashboard_overdue, dashboard_upcoming]
    [{ui: :stack, gap: :xl, children: [*sections, *dashboard_repairs]}]
  end

  private

  # The most common visit: a tool is on the counter and its loan has to be found.
  def dashboard_return_search
    {ui: :form, url: loans_path, method: :get, children: [
      {ui: :hidden_field, name: "view", value: "open"},
      {ui: :stack, width: :full, children: [
        {ui: :input_group, label: "Find a loan to return", name: "q", type: :search,
         placeholder: "Code or name", autocomplete: "off",
         trailing: [{ui: :button, type: :submit, label: "Find loan"}]}
      ]}
    ]}
  end

  def dashboard_overdue
    return [] if @overdue.empty?

    more = {ui: :link, label: "See all #{@overdue_count} overdue loans", href: loans_path(view: "overdue")}
    [dashboard_section("Overdue", dashboard_loan_table("Overdue loans", @overdue),
      (more if @overdue_count > @overdue.size))]
  end

  def dashboard_upcoming
    content = if @upcoming.empty?
      {ui: :text, role: :muted, text: "Nothing is due back in the next #{DashboardController::DAYS_AHEAD} days."}
    else
      dashboard_loan_table("Loans due in the next #{DashboardController::DAYS_AHEAD} days", @upcoming)
    end
    more = {ui: :link, label: "See all #{@open_count} open loans", href: loans_path(view: "open")}
    dashboard_section("Due in the next #{DashboardController::DAYS_AHEAD} days", content,
      (more if @open_count > @overdue.size + @upcoming.size))
  end

  def dashboard_repairs
    return [] if @repairs.empty?

    list = {ui: :grid, columns: "3", min_cell: :card, gap: :lg, children: @repairs.map { |repair| dashboard_repair(repair) }}
    more = {ui: :link, label: "See all #{@repair_count} open repairs", href: repairs_path(view: "open")}
    [dashboard_section("In repair", list, (more if @repair_count > @repairs.size))]
  end

  def dashboard_repair(repair)
    {ui: :stack, gap: :xs, children: [
      {ui: :link, label: repair.tool.name, href: repair_path(repair)},
      {ui: :text, text: repair.issue.truncate(120, separator: " ")},
      {ui: :text, role: :muted, text: "#{repair.tool.code}, since #{day(repair.opened_on)}"}
    ]}
  end

  def dashboard_section(title, content, more = nil)
    {ui: :stack, gap: :sm, children: [{ui: :typography, variant: :h2, text: title}, content, more].compact}
  end

  def dashboard_loan_table(label, loans)
    {ui: :table, label: label, hidden_label: true, presentation: :adaptive,
     headers: [
       {label: "Tool", priority: :primary},
       {label: "Member", priority: :primary}, # primary cells wrap, so long names never push Return off the edge
       {label: "Due"},
       {label: "Action", hidden_label: true}
     ],
     rows: loans.map { |loan| dashboard_loan_row(loan) }}
  end

  def dashboard_loan_row(loan)
    [
      {ui: :link, label: loan.tool.name, href: loan_path(loan)},
      {ui: :stack, gap: :none, children: [
        {ui: :link, label: loan.member.name, href: member_path(loan.member)},
        *dashboard_phone(loan.member)
      ]},
      dashboard_due(loan),
      # The code keeps each link distinct in a screen reader's list of links.
      return_link(loan)
    ]
  end

  def dashboard_phone(member)
    phone = member.phone.to_s.strip
    phone.empty? ? [] : [{ui: :text, role: :muted, text: phone}]
  end

  def dashboard_due(loan)
    late = (Date.current - loan.due_on).to_i
    if late.positive?
      {ui: :badge, tone: :danger, label: "#{pluralize(late, "day")} late"}
    elsif late.zero?
      {ui: :badge, tone: :warning, label: "Today"}
    else
      {ui: :text, text: late == -1 ? "Tomorrow" : day(loan.due_on)}
    end
  end

  def dashboard_nothing_out
    {ui: :empty, title: "No tools are out",
     description: "Loans appear here with their due dates once a tool is checked out.",
     actions: [{ui: :button, label: "Browse available tools", href: tools_path(status: "available")}]}
  end

  # A new library needs a tool and a member before a loan makes sense.
  def dashboard_setup
    if @has_tools
      {ui: :empty, title: "Add your first member",
       description: "The tools are ready. Add the person borrowing one to check it out.",
       actions: [{ui: :button, label: "Add a member", variant: :primary, href: new_member_path}]}
    elsif current_operator.manager?
      {ui: :empty, title: "Add your first tool",
       description: "Give each tool a short code to write on its label. You can lend it as soon as you add a member.",
       actions: [{ui: :button, label: "Add a tool", variant: :primary, href: new_tool_path}]}
    elsif @has_members
      {ui: :empty, title: "No tools yet",
       description: "A manager needs to add the first tool before you can check anything out."}
    else
      {ui: :empty, title: "No tools yet",
       description: "A manager needs to add the first tool. You can add members in the meantime.",
       actions: [{ui: :button, label: "Add a member", variant: :primary, href: new_member_path}]}
    end
  end
end
