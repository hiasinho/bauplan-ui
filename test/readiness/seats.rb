# frozen_string_literal: true

module StudioSeats
  def seat_summary(total, people)
    invited = people.count(&:invited?)
    active = people.size - invited

    # A proportional meter needs a positive denominator.
    if total.zero?
      return [{
        ui: "description_list", title: "Studio seats", layout: "grid", columns: "3",
        description: people.empty? ? "0 seats in total." : "0 seats in total. Over capacity by #{people.size}.",
        items: [
          { term: "Active", value: active.to_s },
          { term: "Invited", value: invited.to_s },
          { term: "Available", value: "0" }
        ]
      }]
    end

    [{
      ui: "capacity_meter", label: "Studio seats", total: total,
      overflow: "show", remainder_label: "Available",
      segments: [
        { label: "Active", value: active, tone: "accent" },
        { label: "Invited", value: invited, tone: "warning" }
      ]
    }]
  end
end
