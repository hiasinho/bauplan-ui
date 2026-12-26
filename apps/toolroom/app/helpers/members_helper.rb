module MembersHelper
  def member_contact_cell(member)
    lines = [member.email, member.phone].filter_map(&:presence)
    lines = ["—"] if lines.empty?
    { ui: :stack, gap: :xs, children: lines.map { |line| { ui: :text, text: line } } }
  end

  def member_loans_cell(open_count, overdue_count)
    return { ui: :text, text: "—" } if open_count.zero?

    children = [{ ui: :text, text: "#{open_count} out" }]
    children << { ui: :badge, label: "#{overdue_count} overdue", tone: :danger } if overdue_count.positive?
    { ui: :cluster, gap: :sm, align: :center, children: children }
  end

  def member_tool_cell(loan)
    { ui: :link, label: "#{loan.tool.name} (#{loan.tool.code})", href: tool_path(loan.tool) }
  end
end
